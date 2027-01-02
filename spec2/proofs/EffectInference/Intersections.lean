import EffectInference.Bounds
import Contracts.Domain

namespace Dep.Chapters
open Slots
variable {n : Nat}

def Widest (ok : Rule n) (x : Env n) :=
  ok x ∧ ∀ y, ok y → le y x

-- Additive inequalities admit binary joins. The intersection restriction does not.
theorem closed (s : Param.Rules n) (x y : Env n)
    (a : Param.valid s x) (b : Param.valid s y) : Param.valid s (union x y) := by
  intro e h
  rw [codeAdd,codeAdd]
  simp only [Bool.or_eq_true]
  exact Or.imp (a e h) (b e h)

-- Form the actual slot in the existing Port model, one dimension.
def quietReceiver (d : Bool) : Review.Port 1 := ⟨fun _ => d, ⟨false,zero⟩⟩
def cells (x : Env 2) : Bool :=
  Review.sharedOK (Review.merge (quietReceiver (x 0)) (quietReceiver (x 1)))
    (quietReceiver false)
theorem intersection (x : Env 2) : cells x ↔ ¬ (x 0 ∧ x 1) := by
  change Review.sharedOK (Review.merge (quietReceiver (x 0)) (quietReceiver (x 1)))
    (quietReceiver false) ↔ ¬ (x 0 ∧ x 1)
  cases x 0 <;> cases x 1 <;> decide

theorem twoSeparate : cells (single 0) ∧ cells (single 1) := by decide
theorem outside (s : Param.Rules 2) : ¬ ∀ x, cells x ↔ Param.valid s x := by
  intro h
  have bad := (h _).mpr (closed s _ _ ((h _).mp twoSeparate.1) ((h _).mp twoSeparate.2))
  exact (intersection _).mp bad ⟨by decide,by decide⟩

-- Add g1(h2). The first demand becomes P OR Q, while the second stays Q.
def again (x : Env 2) : Bool := cells (fun i => if i == 0 then x 0 || x 1 else x 1)
theorem absorbed (x : Env 2) : again x ↔ x 1 = false := by
  unfold again
  rw [intersection]
  simp
  <;> grind
-- A positive mark can rule out the solution chosen by a permission check.
-- It does not select a solution of an ambiguous upper-bound problem.
theorem laterCheck (ok need : Rule n) (p : Env n)
    (mono : ∀ x y, le x y → need x → need y) (w : Widest ok p) :
    need p ↔ ∃ y, ok y ∧ need y := by
  exact ⟨fun h => ⟨p,w.1,h⟩,fun ⟨y,a,b⟩ => mono y p (w.2 y a) b⟩
end Dep.Chapters
