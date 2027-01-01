import Implied.Tests
namespace ConstraintStudy
namespace Publish
open Visible Shape Link Cases
-- Each remaining edge after normalization must assign one flexible
-- name from an owner we can already write. Inputs are the independent
-- roots recovered from the interface, excluding the assigned names.
-- Test a proposed order. It need not be the order seen in the source.
def builds : List Nat → Links → Bool
  | _,[] => true
  | known,(hole i,hole j)::rs =>
      known.contains i && !known.contains j && builds (j::known) rs
  | _,_ => false

def agree (xs : List Nat) (ρ σ : Sub) := ∀ i ∈ xs, ρ i = σ i

theorem unique (d : Family) (known : List Nat) (ls : Links)
    (ok : builds known ls) (ρ σ : Sub) (a : links d ρ ls) (b : links d σ ls)
    (same : agree known ρ σ) :
    ∀ g ∈ ls, act ρ g.1 = act σ g.1 ∧ act ρ g.2 = act σ g.2 := by
  induction ls generalizing known with
  | nil => simp
  | cons p ps ih =>
    rcases p with ⟨l,r⟩
    cases l <;> cases r <;> try contradiction
    rename_i i j
    simp [builds] at ok
    have x := same i ok.1.1
    have left : d.f (ρ i) = Out.found (ρ j) := a _ List.mem_cons_self
    have right : d.f (σ i) = Out.found (σ j) := b _ List.mem_cons_self
    rw [x,right] at left
    have y : ρ j = σ j := (Out.found.inj left).symm
    have step : agree (j::known) ρ σ := by
      intro n h
      rcases List.mem_cons.mp h with rfl|m
      · exact y
      · exact same _ m
    intro g m
    rcases List.mem_cons.mp m with rfl|m
    · exact ⟨x,y⟩
    · exact ih _ ok.2 (fun g h => a g (List.mem_cons_of_mem _ h))
        (fun g h => b g (List.mem_cons_of_mem _ h)) step _ m

-- An equality between different unknown owners' items may still have
-- solutions. That does not make it writable with forward projections.
theorem shared :
    (∃ ρ, links family ρ [(c,t),(u,t)] ∧ ρ 0 ≠ ρ 2) ∧
    ∀ roots, ¬ builds roots [(c,t),(u,t)] := by
  constructor
  · refine ⟨fun i => if i=0 then atom 2 else if i=2 then vec (atom 3) else atom 3,?_,by decide⟩
    intro g h; simp at h
    rcases h with rfl|rfl <;> rfl
  · intro roots; simp [builds,c,t,u]

theorem cycle (roots : List Nat) : ¬ builds roots [(c,t),(t,c)] := by
  simp [builds,c,t]; grind

#guard builds [0] [(c,t),(t,u)]
#guard !builds [0] [(c,atom 5)]
#guard !builds [] [(t,t)]
#guard !builds [0,2] [(c,t),(u,t)]
#guard builds [0] [(c,t)]
end Publish
end ConstraintStudy
