import Matching.Coverage.Matrix
namespace Check

-- Unchecked equality at a generic numeral position cannot give reliable
-- disjointness. For each fixed modulus, the two alternatives below are
-- compared by equality of residues. Both have an explicit fallback.
def route (m n : Nat) :=
  if n % m == 1 % m then 1 else if n % m == 8 % m then 2 else 3

theorem distinct_before_specialising :
    route 11 8 = 2 ∧ ∀ n, route 7 n ≠ 2 := by
  refine ⟨rfl, ?_⟩
  intro n
  unfold route
  have same : 8 % 7 = (1 : Nat) % 7 := rfl
  rw [same]
  split <;> simp_all

-- Any extension of coverage knowledge that only removes possibilities
-- can safely retain the declarations accepted by the two checks, including
-- joint redundancy under a prior union of patterns.
def guaranteed (rows : List Row) (p : Test) (z : Trace) :=
  p z → covers rows z

theorem shape_dominance (f : Form) (above : List Row) (p : Test) :
    shadowed f above p ↔
      ∀ k, ∀ x : Value k f, guaranteed above p (trace f x) := by
  constructor
  · intro h k
    exact shadow_sound h k
  · intro h
    exact (gap_iff ..).mpr (h structural)

-- A later specialisation cannot add a fresh matrix hole.
open Visible
theorem later_substitution (σ ρ : Sub) (f : Form) (rs : List Row)
    (ok : exhaustive f (admitted σ) rs) :
    exhaustive f (admitted (act ρ ∘ σ)) rs := by
  apply no_gap_refines _ ok
  intro t h
  simp only [admitted,Bool.not_eq_true'] at h ⊢
  cases e : dead (act σ t) with
  | false => rfl
  | true =>
    have bad := stable _ ρ e
    rw [comp] at h
    simp_all

end Check
