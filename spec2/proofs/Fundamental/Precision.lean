import Lean
namespace Powers
-- Magnitudes of exact integral binary64 values. Fractional/subnormal
-- values are irrelevant to this example. The argument
-- needs only the 53-bit significand bound.
def Represented (n : Nat) := ∃ m k : Nat, m < 2^53 ∧ n = m * 2^k
theorem highEven {n : Nat} (r : Represented n) (h : n ≥ 2^53) : n % 2 = 0 := by
  obtain ⟨m,k,b,rfl⟩ := r
  cases k with
  | zero => simp at h; omega
  | succ k => rw [Nat.pow_succ,← Nat.mul_assoc]; omega

theorem firstLoss : Represented (2^53) ∧ ¬ Represented (2^53+1) ∧
    Represented (2^53+2) := by
  refine ⟨⟨2^52,1,by decide,by decide⟩,fun r => ?_,⟨2^52+1,1,by decide,by decide⟩⟩
  have := highEven r (by omega)
  omega

end Powers
