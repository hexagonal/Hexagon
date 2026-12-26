import Fundamental.CanonicalDecimal
import Fundamental.Places
namespace PatternKeys
open BuiltinWidening DecimalLaws RationalSemiring

-- Only applicable once the position is a built-in exact type.
-- A key is for testing. No replacement of the matched value is implied.
def key (k : K) (x : Value k) := reduce (meaning k x)

theorem widened_key (s t : K) (x : Value s) (y : Value t)
    (h : widen s t x = some y) : key t y = key s x := by
  unfold key
  rw [exactValue s t x y h]

theorem decimal_key (x y : Decimal) :
    num x = num y ↔ key .dec x = key .dec y := num_iff x y

theorem canonical_key (p : Canon) : key .rat p.val = p :=
  unique _ _ (reduced_value p.val)

theorem int_key (z : Int) : key .int z = whole z :=
  canonical_key (whole z)

theorem nat_key (n : Nat) : key .nat n = whole (Int.ofNat n) :=
  int_key (Int.ofNat n)

theorem direct_decimal (n : Nat) :
    key .dec (Places.direct n) = key .nat n :=
  widened_key .nat .dec n _ (Places.routes n).1

theorem direct_rat (n : Nat) :
    rationals.numeral n = key .nat n := by
  rw [nat_key, fractionLiteral]
  rfl

theorem widen_match (s t : K) (x a : Value s) (y b : Value t)
    (hx : widen s t x = some y) (ha : widen s t a = some b) :
    (key s x = key s a) ↔ (key t y = key t b) := by
  rw [widened_key _ _ _ _ hx, widened_key _ _ _ _ ha]

theorem preserves_whole_match (s t : K) (n : Nat)
    (x : Value s) (y : Value t) (h : widen s t x = some y) :
    key s x = key .nat n ↔ key t y = key .nat n := by
  rw [widened_key _ _ _ _ h]

theorem value_not_key :
    let a := Decimal.mk 100 2
    let b := Decimal.mk 10 1
    key .dec a = key .dec b ∧ a ≠ b ∧ a.places ≠ b.places := by
  dsimp
  exact ⟨unique _ _ (by unfold SameValue; decide +kernel), (by intro h; cases h), by decide⟩

theorem rat_decimal : key .dec ⟨50,2⟩ = key .rat ⟨1,2,by decide⟩ :=
  unique _ _ (by unfold SameValue; decide +kernel)

-- A well formed pair with two literal components must already be canonical
-- to be used in // pattern syntax. Reduction is not pattern acceptance.
theorem cannot_read_two_sixths (q : Canon) (h : q.val.top = 2) :
    q.val.bottom ≠ 6 := by
  intro h6
  have e := q.reduced
  rw [h,h6] at e
  contradiction
end PatternKeys
