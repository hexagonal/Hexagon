import Tuples.Append.Network
namespace AppendModel.Net
open Visible Shape Authority Authority.Append

-- Distinguish a contradiction from a missing arity. Both reject at the
-- owner, but missing arity alone does not prove inconsistency.
inductive Answer (ps : Equations) (js : List Job)
  | ok (σ : Sub) (finished : settled ps js) (valid : model ps js σ)
       (best : ∀ ρ, model ps js ρ → ∀ i, act ρ (σ i) = ρ i)
  | impossible (bad : ∀ ρ, ¬ model ps js ρ)
  | pending (blocked : ¬ settled ps js)

def lift (m : Sharing.MGU ps σ) (r : ready σ j) (mem : j ∈ js) :
    Answer (ps ++ emit σ j) (js.erase j) → Answer ps js
  | .ok s f v b => .ok s ((settleStep m r mem).mp f) ((models m r mem _).mp v)
                    (fun ρ h => b ρ ((models m r mem ρ).mpr h))
  | .impossible h => .impossible fun ρ a => h ρ ((models m r mem ρ).mpr a)
  | .pending h => .pending fun t => h ((settleStep m r mem).mpr t)

def run (ps : Equations) (js : List Job) : Answer ps js :=
  match solve ps with
  | .impossible bad => .impossible fun ρ h => bad ρ h.1
  | .ok σ good best =>
    match h : js.find? (fun j => (headAt σ j).isSome) with
    | some j =>
      have mem := List.mem_of_find?_eq_some h
      have r := List.find?_some h
      lift ⟨good,best⟩ r mem (run (ps ++ emit σ j) (js.erase j))
    | none =>
      if empty : js = [] then
        .ok σ (by simp [settled,empty]) ⟨good,by simp [empty]⟩ (fun ρ e => best ρ e.1)
      else
        .pending (by
          have none : ∀ k ∈ js, ¬ ready σ k := List.find?_eq_none.mp h
          intro f
          have ok : partialOK ps js σ :=
            ⟨good,fun j mem r => False.elim (none _ mem r)⟩
          obtain ⟨j,u⟩ := List.exists_mem_of_ne_nil js empty
          exact none j u (f σ ok j u))
termination_by js.length
decreasing_by
  rw [List.length_erase_of_mem mem]
  have := List.length_pos_of_mem mem
  omega

def accepted : Answer ps js → Bool
  | .ok .. => true
  | _ => false

theorem decision (a : Answer ps js) : accepted a = true ↔ admitted ps js := by
  cases a with
  | ok σ f v b => exact iff_of_true rfl ⟨f,σ,v⟩
  | impossible h => simp [accepted,admitted,h]
  | pending h => simp [accepted,admitted,h]

-- Applies to any two certified solvers, also to different processing orders.
theorem order (e : ∀ ρ, solves ρ ps ↔ solves ρ qs) (p : js.Perm ks)
    (a : Answer ps js) (b : Answer qs ks) : accepted a = accepted b := by
  apply Bool.eq_iff_iff.mpr
  rw [decision,decision,permute e p]

def solved (ps : Equations) (js : List Job) := accepted (run ps js)
def initial : Job := ⟨hole 0,⟨atom 1,hole 1⟩⟩
def second : Job := ⟨hole 1,⟨atom 2,hole 2⟩⟩
def third : Job := ⟨hole 2,⟨hole 5,hole 3⟩⟩
def lastShape := [(hole 3,pack [hole 4,atom 1,atom 2,atom 3])]
def network := [second,initial,third]
#guard solved lastShape network
#guard solved lastShape network.reverse
#guard !solved [] network
#guard solved [(hole 0,pack [])] network
#guard !solved (lastShape ++ [(hole 5,atom 4)]) network
#guard !solved (lastShape ++ [(hole 0,pack [])]) network
#guard !solved [(hole 0,pack [])] [initial,⟨hole 4,⟨atom 3,hole 6⟩⟩]
#guard !solved [] [initial,⟨hole 1,⟨atom 2,hole 0⟩⟩]
#guard !solved [(hole 0,pack [])] [initial,⟨hole 1,⟨atom 2,hole 0⟩⟩]
end AppendModel.Net
