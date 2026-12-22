/- The four built-in scalar types. Fraction represents a rational before
reduction. A conversion to a public Rat also applies reduce. -/
namespace BuiltinWidening

inductive K where | nat | int | dec | rat

structure Decimal where
  coeff : Int
  places : Nat

structure Fraction where
  top : Int
  bottom : Nat
  pos : 0 < bottom

abbrev Value : K → Type
  | .nat => Nat
  | .int => Int
  | .dec => Decimal
  | .rat => Fraction

def asFraction (d : Decimal) : Fraction :=
  ⟨d.coeff, 10 ^ d.places, Nat.pow_pos (by decide)⟩

-- The mathematical interpretation, independent of the destination.
def meaning : (k : K) → Value k → Fraction
  | .nat, n => ⟨Int.ofNat n, 1, by decide⟩
  | .int, z => ⟨z, 1, by decide⟩
  | .dec, d => asFraction d
  | .rat, q => q

def widen : (s t : K) → Value s → Option (Value t)
  | .nat, .nat, n => some n
  | .nat, .int, n => some (Int.ofNat n)
  | .nat, .dec, n => some (Decimal.mk (Int.ofNat n) 0)
  | .nat, .rat, n => some (Fraction.mk (Int.ofNat n) 1 (by decide))
  | .int, .int, i => some i
  | .int, .dec, i => some (Decimal.mk i 0)
  | .int, .rat, i => some (Fraction.mk i 1 (by decide))
  | .dec, .dec, d => some d
  | .dec, .rat, d => some (asFraction d)
  | .rat, .rat, q => some q
  | _, _, _ => none

theorem exactValue (s t : K) (x : Value s) (y : Value t)
    (h : widen s t x = some y) : meaning t y = meaning s x := by
  cases s <;> cases t <;> simp [widen] at h <;> subst y <;> rfl

-- Going through an intermediate type is coherent whenever the path
-- exists. Equality here is even equality of the unreduced presentations.
theorem path (s t u : K) (x : Value s) (y : Value t) (z : Value u)
    (h : widen s t x = some y) (j : widen t u y = some z) :
    widen s u x = some z := by
  cases s <;> cases t <;> cases u <;>
    simp [widen] at h j <;> subst y <;> subst z <;> rfl

-- Compare the values of fractions by cross multiplication. For example,
-- adding two Decs can keep a smaller denominator than adding their
-- fraction presentations. The value is still the same.
def SameValue (x y : Fraction) : Prop :=
  x.top * (y.bottom : Int) = y.top * (x.bottom : Int)

def qadd (x y : Fraction) : Fraction :=
  ⟨x.top * (y.bottom : Int) + y.top * (x.bottom : Int),
    x.bottom * y.bottom, Nat.mul_pos x.pos y.pos⟩

def qmul (x y : Fraction) : Fraction :=
  ⟨x.top * y.top, x.bottom * y.bottom, Nat.mul_pos x.pos y.pos⟩

def dadd (x y : Decimal) : Decimal :=
  let k := max x.places y.places
  ⟨x.coeff * 10 ^ (k - x.places) + y.coeff * 10 ^ (k - y.places), k⟩

def dmul (x y : Decimal) : Decimal :=
  ⟨x.coeff * y.coeff, x.places + y.places⟩

theorem decimalProduct (x y : Decimal) :
    asFraction (dmul x y) = qmul (asFraction x) (asFraction y) := by
  simp [asFraction, dmul, qmul, Nat.pow_add]

private theorem joinPowers (a b : Nat) :
    (10 : Int) ^ a * 10 ^ b = 10 ^ (a + b) := by
  simpa using (congrArg (fun n : Nat => (n : Int)) (Nat.pow_add 10 a b).symm)

theorem decimalSum (x y : Decimal) :
    SameValue (asFraction (dadd x y)) (qadd (asFraction x) (asFraction y)) := by
  simp [SameValue, asFraction, dadd, qadd]
  simp only [Int.add_mul, Int.mul_assoc, joinPowers]
  congr 3 <;> omega
end BuiltinWidening

namespace SignedValues
open BuiltinWidening
def qneg (x : Fraction) : Fraction := ⟨-x.top, x.bottom, x.pos⟩
def qsub (x y : Fraction) := qadd x (qneg y)

def difference (a b : Nat) : Option Int := do
  let x ← widen .nat .int a
  let y ← widen .nat .int b
  return x - y

theorem naturalLaw (a b : Nat) :
    ∃ d : Int, difference a b = some d ∧ d + (b : Int) = (a : Int) ∧
      (d < 0 ↔ a < b) ∧ (∀ z : Int, z + (b : Int) = (a : Int) → z = d) := by
  refine ⟨(a : Int) - (b : Int), rfl, ?_⟩
  exact ⟨by omega, by omega, by intro z; omega⟩
end SignedValues

namespace QuotientValues
open BuiltinWidening
def quotient (x y : Fraction) : Option Fraction :=
  if h : y.top = 0 then none
  else some ⟨if y.top < 0 then -(x.top * (y.bottom : Int)) else x.top * (y.bottom : Int),
             x.bottom * y.top.natAbs, Nat.mul_pos x.pos (Int.natAbs_pos.mpr h)⟩

theorem zero_iff (x y : Fraction) : quotient x y = none ↔ y.top = 0 := by
  unfold quotient
  split <;> simp_all

theorem divideLaw (x y z : Fraction) (h : quotient x y = some z) :
    SameValue (qmul z y) x := by
  unfold quotient at h
  split at h
  · contradiction
  · simp only [Option.some.injEq] at h
    subst z
    simp only [SameValue, qmul, Int.natCast_mul]
    split
    next hn =>
      have he : (y.top.natAbs : Int) = -y.top := by omega
      rw [he]
      simp only [Int.neg_mul, Int.mul_neg]
      ac_rfl
    next hn =>
      have he : (y.top.natAbs : Int) = y.top := by omega
      rw [he]
      ac_rfl

theorem exists_iff (x y : Fraction) :
    (∃ z, quotient x y = some z ∧ SameValue (qmul z y) x) ↔ y.top ≠ 0 := by
  unfold Ne
  rw [← zero_iff x y]
  cases h : quotient x y with
  | none => simp
  | some z => simp [divideLaw _ _ _ h]

def oneThird : Fraction := ⟨1,3,by decide⟩

inductive Divisor where
  | literalZero
  | evaluated (q : Fraction)
inductive Outcome where
  | rejected
  | fault
  | value (q : Fraction)

def atRat (a : Fraction) : Divisor → Outcome
  | .literalZero => .rejected
  | .evaluated b => match quotient a b with
                    | none => .fault
                    | some q => .value q

theorem writtenZero (a : Fraction) : atRat a .literalZero = .rejected := rfl
theorem dynamicZero (a b : Fraction) :
    atRat a (.evaluated b) = .fault ↔ b.top = 0 := by
  rw [← zero_iff a b]
  simp only [atRat]
  cases quotient a b <;> simp
end QuotientValues
