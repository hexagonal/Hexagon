import Fundamental.RatField
namespace RatView
open RationalSemiring RatField BuiltinWidening

def view (q : Canon) : Int × Nat := (q.val.top, q.val.bottom)
def build (p : Int × Nat) := ofParts p.1 p.2
def admissible (p : Int × Nat) := 0 < p.2 ∧ p.1.natAbs.gcd p.2 = 1

theorem exact (n d : Int) : create n d = divide (whole n) (whole d) := rfl

theorem rebuild (q : Canon) : build (view q) = some q := by
  have h : (q.val.bottom : Int) ≠ 0 := by have := q.val.pos; omega
  unfold build view ofParts
  simp only [create_signed _ _ h, ite_eq_right (show ¬ (q.val.bottom : Int) < 0 by omega), Int.natAbs_natCast]
  exact congrArg some (unique _ _ (reduced_value q.val))

theorem image (p : Int × Nat) : (∃ q, view q = p) ↔ admissible p := by
  constructor
  · rintro ⟨q,rfl⟩
    exact ⟨q.val.pos,q.reduced⟩
  · intro h
    exact ⟨⟨⟨p.1,p.2,h.1⟩,h.2⟩,rfl⟩

theorem inverseExactly (p : Int × Nat) :
    (build p).map view = some p ↔ admissible p := by
  rw [← image]
  constructor
  · intro h
    cases e : build p with
    | none => simp [e] at h
    | some q => exact ⟨q, by simpa [e] using h⟩
  · rintro ⟨q,rfl⟩
    rw [rebuild]
    rfl

theorem twoSixths : (build (2,6)).map view = some (1,3) := by decide
theorem impossible : ¬ ∃ q, view q = (2,6) := by rw [image]; unfold admissible; decide
theorem signed : (create 6 (-8)).map view = some (-3,4) := by decide
theorem zero (q : Canon) (h : (view q).1 = 0) : (view q).2 = 1 := by
  have e := (image _).mp ⟨q, rfl⟩
  simpa [h] using e.2
end RatView
