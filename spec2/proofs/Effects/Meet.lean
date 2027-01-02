import Effects.Basis

namespace Dep
variable {n : Nat}

-- Greatest representable common limit. Intersect *allowed sources*,
-- taking a constant true limit to allow every source.
def sharedLimit (f g : Rule n) : Code n :=
  encode (fun x => f x && g x)

theorem meetZero (f g : Rule n) :
    (sharedLimit f g).run zero = (f zero && g zero) := by
  apply Bool.eq_iff_iff.mpr
  simp [run_iff,sharedLimit,encode,zero]

theorem meetSingle (f g : Rule n) (hf : Additive f) (hg : Additive g) (i : Fin n) :
    (sharedLimit f g).run (single i) = (f (single i) && g (single i)) := by
  have a := monotone f hf zero (single i) (by simp [zero])
  have b := monotone g hg zero (single i) (by simp [zero])
  apply Bool.eq_iff_iff.mpr
  simp [run_iff,sharedLimit,encode,single]
  unfold single at *
  grind

theorem meetFits (a f g : Rule n) (ha : Additive a) (hf : Additive f) (hg : Additive g) :
    Below a (sharedLimit f g).run ↔ Below a f ∧ Below a g := by
  rw [← complete _ _ ha (codeAdd _), ← complete _ _ ha hf, ← complete _ _ ha hg]
  simp only [fits,meetZero,meetSingle f g hf hg,Bool.and_eq_true,
    Bool.or_eq_true,Bool.not_eq_true',List.all_eq_true,List.mem_finRange,forall_const]
  grind

-- Two independent captured inputs have no common additive contributor.
-- Substitution can make them equal after the choice has been committed.
theorem meetBeforeSubstitution :
    (sharedLimit (n:=2) (fun x => x 0) (fun x => x 1)).run (fun _ => true) = false ∧
    (sharedLimit (n:=0) (fun _ => true) (fun _ => true)).run zero = true := by decide
end Dep
