import Fundamental.DecimalLaws
namespace RatField
open BuiltinWidening RationalSemiring

theorem whole_inj (i j : Int) : whole i = whole j ↔ i = j :=
  ⟨fun h => congrArg (fun q => q.val.top) h, congrArg whole⟩

theorem ne_zero_one : whole 0 ≠ whole 1 := by
  rw [Ne,whole_inj]; decide

theorem zero_iff (x : Canon) : x = whole 0 ↔ x.val.top = 0 := by
  constructor
  · rintro rfl; rfl
  · intro h; apply unique; simp [SameValue, whole, h]

theorem whole_add (i j : Int) : whole (i+j) = plus (whole i) (whole j) := by
  symm
  apply eq_if (reduced_value _) (reflV _)
  simp [SameValue, qadd, whole]

theorem whole_mul (i j : Int) : whole (i*j) = times (whole i) (whole j) := by
  symm
  apply eq_if (reduced_value _) (reflV _)
  simp [SameValue, qmul, whole]

theorem mul_comm (x y : Canon) : times x y = times y x := by
  apply eq_if (reduced_value _) (reduced_value _)
  simp only [SameValue,qmul,Int.natCast_mul]; ac_rfl

def neg (x : Canon) := reduce (SignedValues.qneg x.val)
def sub (x y : Canon) := reduce (SignedValues.qsub x.val y.val)

theorem add_neg (x : Canon) : plus x (neg x) = whole 0 := by
  apply eq_if (addVal (reflV x) (reduced_value _)) (reflV _)
  simp only [SameValue, SignedValues.qneg, qadd, whole]; grind

theorem neg_add (x : Canon) : plus (neg x) x = whole 0 :=
  (rationals.comm _ _).trans (add_neg x)

theorem sub_exact (x y : Canon) : sub x y = plus x (neg y) :=
  eq_if (reduced_value _) (addVal (reflV _) (reduced_value _)) rfl

def divide (x y : Canon) : Option Canon :=
  (QuotientValues.quotient x.val y.val).map reduce

def reciprocal (x : Canon) := divide (whole 1) x

theorem divide_zero (x y : Canon) : divide x y = none ↔ y = whole 0 := by
  simp only [divide,Option.map_eq_none_iff,QuotientValues.zero_iff,zero_iff]

theorem undo (x y z : Canon) (h : divide x y = some z) : times z y = x := by
  unfold divide at h
  cases hq : QuotientValues.quotient x.val y.val with
  | none => simp [hq] at h
  | some q =>
    simp only [hq,Option.map,Option.some.injEq] at h
    subst z
    exact eq_if (mulVal (reduced_value _) (reflV y)) (reflV x)
      (QuotientValues.divideLaw _ _ _ hq)

theorem defined (x y : Canon) (hy : y ≠ whole 0) : ∃ z, divide x y = some z := by
  cases h : divide x y with
  | none => exact False.elim (hy ((divide_zero x y).mp h))
  | some z => exact ⟨z,rfl⟩

theorem inverse (x : Canon) (hx : x ≠ whole 0) :
    ∃ r, reciprocal x = some r ∧ times x r = whole 1 ∧ times r x = whole 1 := by
  obtain ⟨r,h⟩ := defined (whole 1) x hx
  have hr := undo _ _ _ h
  exact ⟨r,h,(mul_comm x r).trans hr,hr⟩

theorem cancel {a b y : Canon} (hy : y ≠ whole 0) (h : times a y = times b y) : a = b := by
  obtain ⟨r,_,hr,_⟩ := inverse y hy
  calc
    a = times a (whole 1) := (rationals.mulOne _).symm
    _ = times a (times y r) := by rw [hr]
    _ = times (times a y) r := (rationals.mulAssoc _ _ _).symm
    _ = times (times b y) r := by rw [h]
    _ = times b (times y r) := rationals.mulAssoc _ _ _
    _ = b := by rw [hr]; exact rationals.mulOne _

theorem no_zero_divisors (x y : Canon) :
    times x y = whole 0 ↔ x = whole 0 ∨ y = whole 0 := by
  constructor
  · intro h
    by_cases hy : y = whole 0
    · exact Or.inr hy
    · exact Or.inl (cancel hy (h.trans (rationals.zeroMul y).symm))
  · rintro (rfl|rfl)
    · exact rationals.zeroMul y
    · exact rationals.mulZero x

-- The guard is essential. For 0/0 the multiplication equation alone
-- would accept every possible answer.
theorem divide_iff (x y z : Canon) :
    divide x y = some z ↔ y ≠ whole 0 ∧ times z y = x := by
  constructor
  · intro h
    refine ⟨?_, undo _ _ _ h⟩
    intro hz
    have e := (divide_zero x y).mpr hz
    rw [h] at e; contradiction
  · rintro ⟨hy,h⟩
    obtain ⟨r,hr⟩ := defined x y hy
    rw [hr, cancel hy ((undo _ _ _ hr).trans h.symm)]

theorem divide_by_inverse (x y : Canon) :
    divide x y = (reciprocal y).map (times x) := by
  by_cases hy : y = whole 0
  · rw [(divide_zero _ _).mpr hy,reciprocal,(divide_zero _ _).mpr hy]; rfl
  obtain ⟨r,h,_,hr⟩ := inverse y hy
  rw [h,Option.map]
  apply (divide_iff _ _ _).mpr
  refine ⟨hy,(rationals.mulAssoc x r y).trans ?_⟩
  change times x (times r y) = x
  rw [hr]; exact rationals.mulOne _

theorem reciprocal_twice (x r : Canon) (h : reciprocal x = some r) :
    reciprocal r = some x := by
  have eq := undo (whole 1) _ _ h
  apply (divide_iff _ _ _).mpr
  refine ⟨?_, (mul_comm _ _).trans eq⟩
  intro hr
  rw [hr] at eq
  exact ne_zero_one ((rationals.zeroMul x).symm.trans eq)

-- Bundle the mathematical field axioms. This small interface uses the
-- same Semiring as the numeral proof and has no arbitrary inverse of zero.
structure FieldLaws (A : Type) extends NumeralValues.Semiring A where
  neg : A → A
  reciprocal : A → Option A
  distinct : zero ≠ one
  addInverse : ∀ a, add a (neg a) = zero
  mulComm : ∀ a b, mul a b = mul b a
  atZero : reciprocal zero = none
  invert : ∀ a, a ≠ zero → ∃ b,
    reciprocal a = some b ∧ mul a b = one ∧ mul b a = one

def fieldLaws : FieldLaws Canon where
  toSemiring := rationals
  neg := neg
  reciprocal := reciprocal
  distinct := ne_zero_one
  addInverse := add_neg
  mulComm := mul_comm
  atZero := (divide_zero _ _).mpr rfl
  invert := inverse

-- Internal signed quotient for division of two integers.
def create (n d : Int) : Option Canon := divide (whole n) (whole d)

theorem create_zero (n d : Int) : create n d = none ↔ d = 0 := by
  rw [create,divide_zero,whole_inj]

theorem create_signed (n d : Int) (hd : d ≠ 0) :
    create n d = some (reduce ⟨if d < 0 then -n else n, d.natAbs,
      Int.natAbs_pos.mpr hd⟩) := by
  simp only [create,divide,QuotientValues.quotient,whole,hd,↓reduceDIte,
    Nat.one_mul,Int.natCast_one,Int.mul_one,Option.map]

-- Public Rat.create and // take a natural denominator.
def ofParts (n : Int) (d : Nat) := create n d

theorem parts_zero (n : Int) (d : Nat) : ofParts n d = none ↔ d = 0 := by
  rw [ofParts,create_zero]
  simp

theorem parts_reduced (n : Int) (d : Nat) (h : d ≠ 0) :
    ofParts n d = some (reduce ⟨n,d,Nat.pos_of_ne_zero h⟩) := by
  unfold ofParts
  rw [create_signed _ _ (by omega)]
  simp only [ite_eq_right (show ¬ (d : Int) < 0 by omega),Int.natAbs_natCast]

theorem parts_roundtrip (q : Canon) : ofParts q.val.top q.val.bottom = some q := by
  rw [parts_reduced _ _ (Nat.ne_of_gt q.val.pos)]
  exact congrArg some (unique _ _ (reduced_value q.val))

theorem decimal_division (x y : Decimal) :
    DecimalLaws.divide x y = divide (DecimalLaws.value x) (DecimalLaws.value y) := by
  have hz : DecimalLaws.value y = whole 0 ↔ y.coeff = 0 := by
    rw [← DecimalLaws.val_integer, DecimalLaws.val_iff]
    simp [SameValue,asFraction,DecimalLaws.integer]
  cases h : DecimalLaws.divide x y with
  | none =>
    symm
    exact (divide_zero _ _).mpr (hz.mpr ((DecimalLaws.divide_zero _ _).mp h))
  | some r =>
    symm
    refine (divide_iff _ _ _).mpr ⟨?_, DecimalLaws.divide_recovers _ _ _ h⟩
    intro e
    have h0 := (DecimalLaws.divide_zero x y).mpr (hz.mp e)
    rw [h] at h0
    contradiction

theorem sign_example : create 6 (-8) = some ⟨⟨-3,4,by decide⟩,by decide⟩ := by
  rw [create_signed 6 (-8) (by decide)]; rfl

theorem zero_example : divide (whole 0) (whole 0) = none :=
  (divide_zero _ _).mpr rfl
end RatField
