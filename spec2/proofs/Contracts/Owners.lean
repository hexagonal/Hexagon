import Contracts.Publication
namespace Dep.Boundary
open Dep.Review
variable {n m : Nat}

-- A resolved use of a slot. Each function argument has a summary over
-- the same ambient inputs. The ceiling is independently established.
structure Demand (n m : Nat) where
  args : Fin n → Code m
  ceiling : Code m
def argsAt (r : Demand n m) (x : Env m) : Env n := fun i => (r.args i).run x
def serves (p : Port n) (r : Demand n m) :=
  ∀ x, Slots.le (argsAt r x) p.admits ∧
    (p.effect.run (argsAt r x) → r.ceiling.run x)

-- The slot must admit each argument at maximum. An output may depend
-- on a column only when that column obeys the ceiling at every input.
def consumer (r : Demand n m) : Port n :=
  ⟨argsAt r allOn, r.ceiling.run zero,
    fun i => fits (r.args i).run r.ceiling.run⟩

theorem induced (p : Port n) (r : Demand n m) : under p (consumer r) ↔ serves p r := by
  constructor
  · rintro ⟨a,b⟩ x
    have le : Slots.le (argsAt r x) (argsAt r allOn) :=
      fun i => monotone _ (codeAdd (r.args i)) x allOn (by simp [allOn])
    refine ⟨fun i h => a i (le i h),fun act => ?_⟩
    have ev : (consumer r).effect.run (argsAt r x) := b _ le act
    rcases (run_iff _ _).mp ev with z|⟨i,f,v⟩
    · exact monotone _ (codeAdd r.ceiling) zero x (by simp [zero]) z
    · exact (complete _ _ (codeAdd (r.args i)) (codeAdd r.ceiling)).mp f x v
  · intro h
    refine ⟨(h allOn).1,?_⟩
    change ∀ y, Slots.le y (argsAt r allOn) → p.effect.run y → (consumer r).effect.run y
    intro y hy a
    apply (run_iff _ _).mpr
    rcases (run_iff _ _).mp a with base|⟨i,col,on⟩
    · exact .inl ((h zero).2 ((run_iff _ _).mpr (.inl base)))
    · refine .inr ⟨i,?_,on⟩
      apply (complete _ _ (codeAdd (r.args i)) (codeAdd r.ceiling)).mpr
      exact fun x v => (h x).2 ((run_iff _ _).mpr (.inr ⟨i,col,v⟩))

theorem owner (p : Port n) (ps : List (Port n)) (uses : List (Demand n m)) :
    (∃ u, (under p u ∧ ∀ a ∈ ps, under a u) ∧ ∀ r ∈ uses, serves u r) ↔
    ∀ r ∈ uses, serves p r ∧ ∀ a ∈ ps, serves a r := by
  simp only [← induced]
  have e := Owner.solvable p ps (uses.map consumer)
  simpa only [List.forall_mem_map] using e

-- Every positive bound must be met before checking exact invocation marks.
-- This quiet producer fits a permissive ceiling but still does not justify !.
def hush : Port 1 := ⟨allOn,⟨false,zero⟩⟩
def forward : Demand 1 1 := ⟨fun _ => own.effect, own.effect⟩
def noopOnly : Demand 1 1 := ⟨fun _ => hush.effect,hush.effect⟩
theorem examples :
    serves own forward ∧ ¬ serves saver forward ∧
    serves own noopOnly ∧ ¬ serves saver noopOnly ∧
    serves hush forward ∧ hush.effect.run allOn = false := by
  simp only [← induced,← comparison]; decide

-- A least upper bound for producers over already known domains must not
-- be rounded up after a consumer has constrained it.
theorem makeOrReject :
    (∃ u, under own u ∧ serves u noopOnly) ∧
    ¬ (∃ u, under own u ∧ under saver u ∧ serves u noopOnly) := by
  obtain ⟨_,_,r,s,_⟩ := examples
  refine ⟨⟨own,self _,r⟩,?_⟩
  rintro ⟨u,_,w,h⟩
  exact s ((induced _ _).mp (Owner.trans w ((induced _ _).mpr h)))
end Dep.Boundary
