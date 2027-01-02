import EffectInference.Additive
namespace Resolution
open Singles
open Dep.Review

-- Receiver requirements have been reduced to two independent permissions.
-- In the silent receiver case the domain intersection is the only obstacle
-- to installing a receiver limited to silent actions.
def recv (p : Bool) : Port 1 := ⟨fun _ => p, ⟨false,Dep.zero⟩⟩
theorem setStrict (p q : Bool) :
    Dep.Review.compare (recv false) (merge (recv p) (recv q)) ↔
      (p && q) = false := by
  cases p <;> cases q <;> decide

def clash : Inc 2 :=
  ⟨fun x => x 0 && x 1,fun _ => false,
    fun _ _ h v => by
      simp only [Bool.and_eq_true] at v ⊢
      exact ⟨h _ v.1,h _ v.2⟩,
    fun _ _ _ => id⟩
def linkPQ : Inc 2 := ⟨fun x => x 0, fun x => x 1,fun _ _ h => h 0,fun _ _ h => h 1⟩
def wire := [clash,linkPQ]
theorem wireValid (x : Env 2) : Valid wire x ↔ x 0 = false := by
  simp only [Valid,wire,List.mem_cons,List.not_mem_nil,or_false,forall_eq_or_imp,forall_eq]
  simp [clash,linkPQ]
  grind
theorem requiresAnnotation :
    ¬ Valid wire (run wire 2) ∧ Widest wire (one 1) := by
  refine ⟨?_,?_,?_⟩
  · rw [wireValid]; decide
  · rw [wireValid]; decide
  · intro x h i a
    have off := (wireValid x).mp h
    have neq : i ≠ 0 := by intro e; simp [e,off] at a
    have eq : i = 1 := by omega
    simp [one,eq]
end Resolution
