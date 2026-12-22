import Fundamental.RatField
namespace Compact
open BuiltinWidening RationalSemiring DecimalLaws

-- One abstract storage domain. No promise that a big integer fits in
-- a machine word. The integer constructor denotes the existing Int object.
inductive Raw where
  | int (i : Int)
  | scaled (d : Decimal)
  | ratio (q : Canon)

def asInt : Raw → Option Int
  | .int i => some i
  | _ => none

def asNat : Raw → Option Nat
  | .int i => if i < 0 then none else some i.toNat
  | _ => none

def asDec : Raw → Option Decimal
  | .int i => some (integer i)
  | .scaled d => if d.places = 0 then none else some d
  | _ => none

def asRat : Raw → Option Canon
  | .int i => some (whole i)
  | .ratio q => if q.val.bottom = 1 then none else some q
  | _ => none

def packD (d : Decimal) :=
  if d.places = 0 then Raw.int d.coeff else Raw.scaled d

def packQ (q : Canon) :=
  if q.val.bottom = 1 then Raw.int q.val.top else Raw.ratio q

theorem wholeD (z : Int) : packD (integer z) = .int z := rfl
theorem wholeQ (z : Int) : packQ (whole z) = .int z := rfl

theorem unpackD (d : Decimal) : asDec (packD d) = some d := by
  cases d with
  | mk c p => cases p <;> rfl

theorem unpackQ (q : Canon) : asRat (packQ q) = some q := by
  unfold packQ
  split
  · next h =>
    have eq : whole q.val.top = q := by
      apply unique
      change q.val.top * (q.val.bottom : Int) = q.val.top * (1 : Nat)
      rw [h]
    exact congrArg some eq
  · next h => simp [asRat,h]

theorem repackD {r : Raw} {d : Decimal} (h : asDec r = some d) : packD d = r := by
  cases r with
  | int i => simp [asDec] at h; subst d; rfl
  | scaled v =>
    by_cases p : v.places = 0
    · simp [asDec,p] at h
    · simp [asDec,p] at h; subst d; simp [packD,p]
  | ratio => contradiction

theorem repackQ {r : Raw} {q : Canon} (h : asRat r = some q) : packQ q = r := by
  cases r with
  | int i => simp [asRat] at h; subst q; rfl
  | ratio v =>
    by_cases p : v.val.bottom = 1
    · simp [asRat,p] at h
    · simp [asRat,p] at h; subst q; simp [packQ,p]
  | scaled => contradiction

theorem integerD_iff (d : Decimal) :
    (∃ z, packD d = .int z) ↔ d.places = 0 := by
  unfold packD; split <;> simp_all

theorem integerQ_iff (q : Canon) :
    (∃ z, packQ q = .int z) ↔ q.val.bottom = 1 := by
  unfold packQ; split <;> simp_all

theorem decimal_identity (x y : Decimal) :
    packD x = packD y ↔ value x = value y ∧ x.places = y.places := by
  rw [←same_iff]
  constructor
  · intro h; simpa only [unpackD,Option.some.injEq] using congrArg asDec h
  · exact congrArg packD

theorem rational_identity (x y : Canon) : packQ x = packQ y ↔ x = y := by
  constructor
  · intro h; simpa only [unpackQ,Option.some.injEq] using congrArg asRat h
  · exact congrArg packQ

-- All pair-based observers and binary operations can be transported.
-- A real implementation may use specialized integer paths instead.
def binary {A : Type} (unpack : Raw → Option A) (pack : A → Raw)
    (op : A → A → A) (x y : Raw) : Option Raw := do
  let a ← unpack x
  let b ← unpack y
  pure (pack (op a b))

theorem decimal_ops (op : Decimal → Decimal → Decimal) (x y : Decimal) :
    binary asDec packD op (packD x) (packD y) = some (packD (op x y)) := by
  simp [binary,unpackD]

theorem rational_ops (op : Canon → Canon → Canon) (x y : Canon) :
    binary asRat packQ op (packQ x) (packQ y) = some (packQ (op x y)) := by
  simp [binary,unpackQ]

theorem add_integer (z w : Int) :
    binary asRat packQ plus (.int z) (.int w) = some (.int (z+w)) := by
  rw [←wholeQ z,←wholeQ w,rational_ops,←RatField.whole_add,wholeQ]

theorem multiply_integer (z w : Int) :
    binary asRat packQ times (.int z) (.int w) = some (.int (z*w)) := by
  rw [←wholeQ z,←wholeQ w,rational_ops,←RatField.whole_mul,wholeQ]

theorem integer_routes (z : Int) :
    packQ (value (integer z)) = packD (integer z) := by rw [val_integer]; rfl

-- One object can be read at all the destinations of the five widenings.
theorem natural_views (n : Nat) :
    asNat (.int n) = some n ∧ asInt (.int n) = some n ∧
    asDec (.int n) = some (integer n) ∧ asRat (.int n) = some (whole n) := by
  simp [asNat, asInt, asDec, asRat]

theorem integer_views (z : Int) :
    asDec (.int z) = some (integer z) ∧ asRat (.int z) = some (whole z) :=
  ⟨rfl,rfl⟩
end Compact
