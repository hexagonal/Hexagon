import Fundamental.RationalSemiring
namespace DecimalLaws
open BuiltinWidening RationalSemiring NumeralValues

def integer (z : Int) : Decimal := ⟨z, 0⟩
def neg (x : Decimal) : Decimal := ⟨-x.coeff, x.places⟩
def sub (x y : Decimal) := dadd x (neg y)
def power (x : Decimal) (n : Nat) : Decimal := ⟨x.coeff ^ n, x.places * n⟩
def value (x : Decimal) : Canon := reduce (asFraction x)

theorem retained (x y : Decimal) (n : Nat) :
    (dadd x y).places = max x.places y.places ∧
    (sub x y).places = max x.places y.places ∧
    (neg x).places = x.places ∧
    (dmul x y).places = x.places + y.places ∧
    (power x n).places = x.places * n := by
  exact ⟨rfl, rfl, rfl, rfl, rfl⟩

-- Even with coefficient one, a product can exceed any proposed cap.
theorem beyond (cap : Nat) :
    dmul ⟨1, cap⟩ ⟨1, 1⟩ = ⟨1, cap + 1⟩ ∧
    (dmul ⟨1, cap⟩ ⟨1, 1⟩).places > cap :=
  ⟨rfl, Nat.lt_succ_self _⟩

theorem val_iff (x y : Decimal) :
    value x = value y ↔ SameValue (asFraction x) (asFraction y) := by
  constructor
  · intro h
    have hx : SameValue (value x).val (asFraction x) := reduced_value _
    rw [h] at hx
    exact trans (Eq.symm hx) (reduced_value _)
  · exact eq_if (reduced_value _) (reduced_value _)

-- The exact criterion for the stronger record equality.
theorem same_iff (x y : Decimal) :
    x = y ↔ value x = value y ∧ x.places = y.places := by
  constructor
  · rintro rfl; exact ⟨rfl,rfl⟩
  · rintro ⟨h, hp⟩
    have h' := (val_iff x y).mp h
    change x.coeff * ((10 ^ y.places : Nat) : Int) =
      y.coeff * ((10 ^ x.places : Nat) : Int) at h'
    rw [hp] at h'
    have pos : 0 < (10 ^ y.places : Nat) := Nat.pow_pos (by decide)
    have hc := Int.eq_of_mul_eq_mul_right (by omega) h'
    cases x; cases y; simp_all

theorem val_integer (z : Int) : value (integer z) = whole z := by
  apply unique
  exact reduced_value (asFraction (integer z))

theorem val_add (x y : Decimal) :
    value (dadd x y) = plus (value x) (value y) :=
  eq_if (reduced_value _) (addVal (reduced_value _) (reduced_value _)) (decimalSum x y)

theorem val_mul (x y : Decimal) :
    value (dmul x y) = times (value x) (value y) := by
  apply eq_if (reduced_value _) (mulVal (reduced_value _) (reduced_value _))
  rw [decimalProduct]
  rfl

theorem val_neg (x : Decimal) :
    value (neg x) = reduce (SignedValues.qneg (value x).val) := by
  apply eq_if (reduced_value _) (reduced_value _)
  have h : SameValue (value x).val (asFraction x) := reduced_value _
  simp only [SameValue, asFraction, neg, SignedValues.qneg, Int.neg_mul] at *
  rw [h]

theorem val_sub (x y : Decimal) :
    value (sub x y) = reduce (SignedValues.qsub (value x).val (value y).val) := by
  rw [sub,val_add,val_neg]
  exact eq_if (addVal (reflV _) (reduced_value _)) (reduced_value _) rfl

theorem power_zero (x : Decimal) : power x 0 = integer 1 := by
  simp [power, integer]
theorem power_succ (x : Decimal) (n : Nat) :
    power x (n+1) = dmul (power x n) x := by
  simp only [power, dmul, Int.pow_succ, Nat.mul_succ]

def ratPow (x : Canon) : Nat → Canon
  | 0 => whole 1
  | n+1 => times (ratPow x n) x

theorem val_pow (x : Decimal) (n : Nat) :
    value (power x n) = ratPow (value x) n := by
  induction n with
  | zero => rw [power_zero, val_integer, ratPow]
  | succ n ih => rw [power_succ, val_mul, ih, ratPow]

/-! Numerical equality. The quotient is for reasoning about laws only.
The operational model keeps each original Decimal, including its places. -/
def numerical : Setoid Decimal where
  r x y := value x = value y
  iseqv := ⟨fun _ => rfl, Eq.symm, Eq.trans⟩

abbrev Number := Quotient numerical
def num : Decimal → Number := Quotient.mk numerical
def embed : Number → Canon := Quotient.lift value (fun _ _ h => h)

theorem inject {a b : Number} : embed a = embed b → a = b :=
  Quotient.inductionOn₂ a b (fun _ _ h => Quotient.sound h)

theorem num_iff (x y : Decimal) :
    num x = num y ↔ value x = value y :=
  ⟨fun h => congrArg embed h, fun h => inject h⟩

def add : Number → Number → Number :=
  Quotient.lift₂ (fun x y => num (dadd x y)) (by
    intro x y a b hx hy
    change value x = value a at hx
    change value y = value b at hy
    rw [num_iff, val_add, val_add, hx, hy])

def mul : Number → Number → Number :=
  Quotient.lift₂ (fun x y => num (dmul x y)) (by
    intro x y a b hx hy
    change value x = value a at hx
    change value y = value b at hy
    rw [num_iff, val_mul, val_mul, hx, hy])

def opposite : Number → Number :=
  Quotient.lift (fun x => num (neg x)) (by
    intro x y h
    change value x = value y at h
    rw [num_iff,val_neg,val_neg,h])

def cast (z : Int) := num (integer z)

theorem cast_map (z : Int) : embed (cast z) = whole z := val_integer z
theorem add_map (x y : Number) : embed (add x y) = plus (embed x) (embed y) :=
  Quotient.inductionOn₂ x y val_add
theorem mul_map (x y : Number) : embed (mul x y) = times (embed x) (embed y) :=
  Quotient.inductionOn₂ x y val_mul

-- All the laws from the existing numeral model, transported along the
-- injective map from decimal numbers to canonical rationals.
def decimals : Semiring Number where
  zero := cast 0
  one := cast 1
  add := add
  mul := mul
  assoc x y z := by
    apply inject; simp only [add_map]; exact rationals.assoc _ _ _
  comm x y := by
    apply inject; simp only [add_map]; exact rationals.comm _ _
  addZero x := by
    apply inject; rw [add_map, cast_map]; exact rationals.addZero _
  mulAssoc x y z := by
    apply inject; simp only [mul_map]; exact rationals.mulAssoc _ _ _
  mulOne x := by
    apply inject; rw [mul_map, cast_map]; exact rationals.mulOne _
  oneMul x := by
    apply inject; rw [mul_map, cast_map]; exact rationals.oneMul _
  mulZero x := by
    apply inject; rw [mul_map, cast_map]; exact rationals.mulZero _
  zeroMul x := by
    apply inject; rw [mul_map, cast_map]; exact rationals.zeroMul _
  left x y z := by
    apply inject; simp only [mul_map, add_map]; exact rationals.left _ _ _
  right x y z := by
    apply inject; simp only [mul_map, add_map]; exact rationals.right _ _ _

theorem cancel_record (x : Decimal) : dadd x (neg x) = ⟨0, x.places⟩ := by
  simp [dadd, neg]; omega

theorem zero_places (n : Nat) : num ⟨0, n⟩ = cast 0 := by
  rw [cast, num_iff, val_iff]
  simp [SameValue, asFraction, integer]

theorem inverse (x : Number) : add x (opposite x) = cast 0 := by
  induction x using Quotient.inductionOn with
  | _ x =>
    change num (dadd x (neg x)) = cast 0
    rw [cancel_record,zero_places]

theorem mul_comm (x y : Number) : mul x y = mul y x := by
  induction x, y using Quotient.inductionOn₂ with
  | _ x y =>
    change num (dmul x y) = num (dmul y x)
    simp only [dmul, Int.mul_comm x.coeff, Nat.add_comm x.places]

theorem sub_is_add_neg (x y : Decimal) :
    num (sub x y) = add (num x) (opposite (num y)) := rfl

theorem int_faithful (m n : Int) : cast m = cast n ↔ m = n := by
  rw [cast,cast,num_iff,val_iff]
  simp [SameValue,asFraction,integer]

theorem int_add (m n : Int) : cast (m+n) = add (cast m) (cast n) := by
  change num (integer (m+n)) = num (dadd (integer m) (integer n))
  simp [integer,dadd]

theorem int_mul (m n : Int) : cast (m*n) = mul (cast m) (cast n) := rfl
theorem int_neg (m : Int) : cast (-m) = opposite (cast m) := rfl

theorem numeral (n : Nat) : decimals.numeral n = cast n := by
  refine decimals.agrees (fun i => cast i) rfl rfl ?_ n
  intro i j
  rw [Int.natCast_add]
  exact int_add _ _

theorem nat_faithful (m n : Nat) : decimals.numeral m = decimals.numeral n ↔ m = n := by
  rw [numeral,numeral,int_faithful]
  omega

/-! Which equations survive when comparing complete records? -/
theorem same_num (x y : Decimal) :
    x = y ↔ num x = num y ∧ x.places = y.places := by
  rw [num_iff, same_iff]

-- In particular the identity for a sum is zero with zero places.
theorem summable_records (x y z : Decimal) :
    dadd (dadd x y) z = dadd x (dadd y z) ∧
    dadd x y = dadd y x ∧
    dadd x (integer 0) = x ∧ dadd (integer 0) x = x := by
  refine ⟨(same_num _ _).mpr ⟨decimals.assoc (num x) (num y) (num z), ?_⟩,
    (same_num _ _).mpr ⟨decimals.comm (num x) (num y), ?_⟩,
    (same_num _ _).mpr ⟨decimals.addZero (num x), ?_⟩, (same_num _ _).mpr ⟨?_, ?_⟩⟩
  · simp only [dadd]; omega
  · simp only [dadd]; omega
  · simp [dadd,integer]
  · exact (decimals.comm decimals.zero (num x)).trans (decimals.addZero _)
  · simp [dadd,integer]

theorem distrib_records (x y z : Decimal) :
    dmul x (dadd y z) = dadd (dmul x y) (dmul x z) ∧
    dmul (dadd x y) z = dadd (dmul x z) (dmul y z) := by
  refine ⟨(same_num _ _).mpr ⟨decimals.left (num x) (num y) (num z), ?_⟩,
          (same_num _ _).mpr ⟨decimals.right (num x) (num y) (num z), ?_⟩⟩
  all_goals simp only [dmul,dadd]; omega

theorem product_records (x y z : Decimal) :
    dmul (dmul x y) z = dmul x (dmul y z) ∧
    dmul x y = dmul y x ∧
    dmul x (integer 1) = x ∧ dmul (integer 1) x = x := by
  simp [dmul,integer,Int.mul_assoc,Nat.add_assoc,Int.mul_comm x.coeff y.coeff,
    Nat.add_comm x.places y.places]
  constructor <;> ac_rfl

theorem zeros_observable (x : Decimal) :
    (dmul x (integer 0) = integer 0 ↔ x.places = 0) ∧
    (dmul (integer 0) x = integer 0 ↔ x.places = 0) ∧
    (sub x x = integer 0 ↔ x.places = 0) := by
  simp [sub, cancel_record, dmul, integer]

theorem trailing_zero (x : Decimal) :
    num ⟨x.coeff * 10, x.places + 1⟩ = num x ∧
    (⟨x.coeff * 10, x.places + 1⟩ : Decimal) ≠ x := by
  constructor
  · rw [num_iff, val_iff]
    simp only [SameValue, asFraction, Nat.pow_succ, Int.natCast_mul, show ((10 : Nat) : Int) = 10 from rfl]
    ac_rfl
  · intro h
    have he := congrArg Decimal.places h
    simp at he

/-! Exact division through signed fractions.
None denotes division by zero in the mathematical model. -/
def divide (x y : Decimal) : Option Canon :=
  (QuotientValues.quotient (asFraction x) (asFraction y)).map reduce

theorem divide_zero (x y : Decimal) : divide x y = none ↔ y.coeff = 0 := by
  simp [divide, QuotientValues.zero_iff, asFraction]

theorem divide_recovers (x y : Decimal) (r : Canon) (h : divide x y = some r) :
    times r (value y) = value x := by
  unfold divide at h
  cases hq : QuotientValues.quotient (asFraction x) (asFraction y) with
  | none => simp [hq] at h
  | some q =>
    simp only [hq,Option.map, Option.some.injEq] at h
    subst r
    exact eq_if (mulVal (reduced_value q) (reduced_value _)) (reduced_value _)
      (QuotientValues.divideLaw _ _ _ hq)

theorem divide_exists (x y : Decimal) :
    (∃ r, divide x y = some r ∧ times r (value y) = value x) ↔ y.coeff ≠ 0 := by
  unfold Ne; rw [← divide_zero x y]
  cases h : divide x y with
  | none => simp
  | some r => simp [divide_recovers x y r h]

theorem ten_mod_three (n : Nat) : 10 ^ n % 3 = 1 := by
  induction n with
  | zero => rfl
  | succ n ih => rw [Nat.pow_succ,Nat.mul_mod,ih]

-- No coefficient and no finite number of decimal places can encode 1/3.
theorem no_third (x : Decimal) :
    ¬ SameValue (asFraction x) QuotientValues.oneThird := by
  intro h
  change x.coeff * ((3 : Nat) : Int) = 1 * ((10 ^ x.places : Nat) : Int) at h
  have := ten_mod_three x.places
  omega

theorem no_decimal_division :
    ¬ ∃ x : Decimal, mul (num x) (cast 3) = cast 1 := by
  rintro ⟨x,h⟩
  change num (dmul x (integer 3)) = num (integer 1) at h
  rw [num_iff,val_iff] at h
  apply no_third x
  simpa [SameValue, asFraction, dmul, integer, QuotientValues.oneThird] using h

-- Sharp boundary for converting a canonical Rat back to a Dec, at
-- any specified number of places. Reduction is essential here.
theorem representable (r : Canon) (n : Nat) :
    (∃ c : Int, value ⟨c, n⟩ = r) ↔ r.val.bottom ∣ 10 ^ n := by
  constructor
  · rintro ⟨c, rfl⟩
    let p := asFraction ⟨c,n⟩
    exact ⟨factor p, (bottom_eq p).symm⟩
  · rintro ⟨k,hk⟩
    refine ⟨r.val.top * (k : Int), ?_⟩
    apply unique
    apply trans (reduced_value _)
    change r.val.top * (k : Int) * (r.val.bottom : Int) = r.val.top * ((10 ^ n : Nat) : Int)
    rw [hk, Int.natCast_mul]
    ac_rfl

theorem exact_decimal (r : Canon) :
    (∃ x, value x = r) ↔ ∃ n : Nat, r.val.bottom ∣ 10 ^ n := by
  constructor
  · rintro ⟨⟨c,n⟩, h⟩
    exact ⟨n, (representable r n).mp ⟨c,h⟩⟩
  · rintro ⟨n, h⟩
    obtain ⟨c,hc⟩ := (representable r n).mpr h
    exact ⟨⟨c,n⟩,hc⟩

theorem third_example :
    divide ⟨100,2⟩ ⟨30,1⟩ = some (reduce QuotientValues.oneThird) ∧
    times (reduce QuotientValues.oneThird) (value ⟨30,1⟩) = value ⟨100,2⟩ := by
  have eq : divide ⟨100,2⟩ ⟨30,1⟩ = some (reduce QuotientValues.oneThird) := by
    unfold divide QuotientValues.quotient
    rw [dite_eq_right (by decide)]
    apply congrArg some
    apply unique
    unfold SameValue
    decide
  exact ⟨eq,divide_recovers _ _ _ eq⟩
end DecimalLaws
