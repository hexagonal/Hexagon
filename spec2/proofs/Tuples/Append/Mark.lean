import Foundations.Choices.Controllers
namespace Cuts.Mark
open Visible Shape Authority Authority.Append AppendModel AppendModel.Net AppendModel.Instances Eligibility

-- 'id' has one fresh argument/result variable. Eliminating that auxiliary
-- equation identifies the whole function type, not just its codomain.
theorem identityCall (ρ : Sub) (input output : Shape) :
    (∃ a, a = act ρ input ∧ a = act ρ output) ↔
      act ρ input = act ρ output := by simp

def mark (out : Shape) : Job := ⟨hole 0,⟨atom 10,out⟩⟩
def cut (computed : Bool) : Cut :=
  ⟨[],computed,fn (hole 0) (hole 1),[mark (hole 1)],[]⟩

theorem share : (cut true).waits [hole 0] := computedDomain ..
theorem independent : ¬ (cut false).waits [hole 0] := by
  intro w
  have m := w (show 0 ∈ support [hole 0] by simp [support,fv])
  simp [Cut.shared,held,Cut.seeds,cut,support,ExportCheck.close] at m

-- Before a call contributes a length, even a computed lambda has
-- no answer at the owner. Its input is shared but its arity is unknown.
theorem missing : ¬ admitted [] [mark (hole 1)] := by
  intro h
  have no : ¬ ready hole (mark (hole 1)) := by
    have different (i : Nat) (xs : Types) : hole i ≠ pack xs := by cases xs <;> simp [pack]
    rw [readyIff]; simp [mark,act,different]
  exact no (h.1 hole ⟨trivial, by simpa using fun e => False.elim (no e)⟩ _ (by simp))

-- When the input is shared and the payload fixed, the output of any
-- legal use is forced by the original. No propagation before discharge.
theorem forcedOutput {base use : Sub} (ok : respects (cut true) base use)
    (a : holds base (mark (hole 1))) (b : holds use (mark (hole 1))) :
    base 1 = use 1 := by
  have h : base 0 = use 0 := uniform share ok (hole 0) (by simp)
  obtain ⟨xs,e,fx⟩ := a
  obtain ⟨ys,d,fy⟩ := b
  have same : xs = ys := inject (e.symm.trans (h.trans d))
  subst ys
  exact (fx _ (List.mem_singleton_self _)).trans (fy _ (List.mem_singleton_self _)).symm

-- A general reduction for an arbitrary family of append results on a
-- shared source. Keep the original along with the copies. Extra equations
-- may relate calls, payloads and outputs. Cells may be symbolic.
def jobs (src : Shape) (us : List Use) := us.map fun u => Job.mk src u
def calls (src : Shape) (xs : Types) (ps : Equations) := (src,pack xs) :: ps

theorem reduction (src : Shape) (us : List Use) (xs : Types) (ps : Equations) (ρ : Sub) :
    model (calls src xs ps) (jobs src us) ρ ↔
    solves ρ (equations src us xs ++ ps) := by
  rw [joined, equations,solves,useEqs,mapped]
  have aux (u : Use) (t : act ρ src = pack (xs.map (act ρ))) :
      holds ρ ⟨src,u⟩ ↔ matchUse ρ (xs.map (act ρ)) u := by
    constructor
    · rintro ⟨ys,e,h⟩
      exact inject (e.symm.trans t) ▸ h u (by simp)
    · exact fun h => ⟨_,t,by simpa using h⟩
  simp only [model,calls,solves,mapped,jobs,List.forall_mem_map]
  constructor
  · rintro ⟨⟨a,b⟩,h⟩
    exact ⟨⟨a,fun u m => (aux u a).mp (h u m)⟩,b⟩
  · rintro ⟨⟨a,h⟩,b⟩
    exact ⟨⟨a,b⟩,fun u m => (aux u a).mpr (h u m)⟩

theorem exactCalls (src : Shape) (us : List Use) (xs : Types) (ps : Equations) :
    solved (calls src xs ps) (jobs src us) = true ↔
    ∃ ρ, solves ρ (equations src us xs ++ ps) := by
  rw [Net.solved,decision,admitted]
  have h : settled (calls src xs ps) (jobs src us) := by
    intro ρ ok j m
    obtain ⟨u,_,rfl⟩ := List.mem_map.mp m
    exact (readyIff ..).mpr (.inl ⟨_,by simpa only [mapped] using ok.1.1⟩)
  simp only [h,true_and,reduction]

theorem principal (src : Shape) (us : List Use) (xs : Types) (ps : Equations)
    (h : ∃ ρ, solves ρ (equations src us xs ++ ps)) :
    ∃ σ, Principal (calls src xs ps) (jobs src us) σ :=
  existsPrincipal ((decision (run _ _)).mp ((exactCalls ..).mpr h))

-- Incompatible widths and same-width disagreements are both errors.
theorem different (ps : Equations) (js : List Job) (x y : Types)
    (h : admitted ((hole 0,pack x)::(hole 0,pack y)::ps) js) :
    ∃ ρ, x.map (act ρ) = y.map (act ρ) := by
  obtain ⟨_,ρ,a,_⟩ := h
  refine ⟨ρ,inject ?_⟩
  rw [←mapped,←mapped]
  exact a.1.symm.trans a.2.1

def demo := [mark (hole 1),mark (hole 2)]
def name := atom 11
def flag := atom 10
def arg : Equations := [(hole 0,pack [name])]
#guard solved arg demo
#guard solved (arg ++ [(hole 2,pack [name,flag])]) demo
#guard !solved (arg ++ [(hole 2,pack [flag,name])]) demo
#guard !solved (arg ++ [(hole 0,pack [])]) demo
#guard !solved (arg ++ [(hole 0,pack [flag])]) demo
#guard solved [(hole 2,pack [name,flag])] demo
#guard !solved [(hole 2,pack [])] demo
#guard !solved [(hole 2,app name (hole 3))] demo
-- Merely constraining a separate copy cannot settle the original body.
#guard !solved [(hole 4,pack [name])] [mark (hole 1),⟨hole 4,⟨flag,hole 2⟩⟩]
end Cuts.Mark
