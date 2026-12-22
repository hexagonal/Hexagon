import Fundamental.BuiltinWidening
import Fundamental.NumeralValues
namespace RationalSemiring
open BuiltinWidening NumeralValues

structure Canon where
  val : Fraction
  reduced : val.top.natAbs.gcd val.bottom = 1

def factor (p : Fraction) := p.top.natAbs.gcd p.bottom

theorem top_eq (p : Fraction) :
    p.top / (factor p : Int) * (factor p : Int) = p.top :=
  Int.ediv_mul_cancel (Int.dvd_natAbs.mp (Int.ofNat_dvd.mpr (Nat.gcd_dvd_left _ _)))

theorem bottom_eq (p : Fraction) : p.bottom / factor p * factor p = p.bottom :=
  Nat.div_mul_cancel (Nat.gcd_dvd_right _ _)

def reduce (p : Fraction) : Canon where
  val :=
    ⟨p.top / (factor p : Int), p.bottom / factor p, by
      have h := bottom_eq p
      have := p.pos
      cases he : p.bottom / factor p with
      | zero => rw [he,Nat.zero_mul] at h; omega
      | succ => omega⟩
  reduced := by
    change (p.top / (factor p : Int)).natAbs.gcd (p.bottom / factor p) = 1
    apply Nat.eq_of_mul_eq_mul_right (m := factor p) (Nat.gcd_pos_of_pos_right _ p.pos)
    rw [← Nat.gcd_mul_right, bottom_eq, Nat.one_mul]
    have h := congrArg Int.natAbs (top_eq p)
    rw [Int.natAbs_mul, Int.natAbs_natCast] at h
    rw [h]; rfl

theorem reduced_value (p : Fraction) : SameValue (reduce p).val p := by
  let a := p.top / (factor p : Int)
  let b := p.bottom / factor p
  change a * (p.bottom : Int) = p.top * (b : Int)
  have hn : a * (factor p : Int) = p.top := top_eq p
  have hd : (b : Int) * (factor p : Int) = p.bottom := by
    rw [← Int.natCast_mul]; exact congrArg Nat.cast (bottom_eq p)
  rw [← hd, ← hn]; grind

theorem unique (p q : Canon) (same : SameValue p.val q.val) : p = q := by
  have h := congrArg Int.natAbs same
  simp only [Int.natAbs_mul, Int.natAbs_natCast] at h
  have den : p.val.bottom = q.val.bottom := by
    have eq := congrArg (fun k => Nat.gcd k (p.val.bottom * q.val.bottom)) h
    rw [Nat.gcd_mul_right,p.reduced,Nat.one_mul,Nat.mul_comm p.val.bottom,
        Nat.gcd_mul_right,q.reduced,Nat.one_mul] at eq
    exact eq.symm
  have top : p.val.top = q.val.top := by
    unfold SameValue at same
    rw [den] at same
    exact Int.eq_of_mul_eq_mul_right (by have := q.val.pos; omega) same
  cases p with
  | mk a ha =>
    cases q with
    | mk b hb => cases a; cases b; simp_all

def whole (z : Int) : Canon := ⟨⟨z,1,by decide⟩,Nat.gcd_one_right _⟩
def plus (x y : Canon) := reduce (qadd x.val y.val)
def times (x y : Canon) := reduce (qmul x.val y.val)

theorem trans {a b c : Fraction} (x : SameValue a b) (y : SameValue b c) : SameValue a c := by
  apply Int.eq_of_mul_eq_mul_right (a := (b.bottom : Int)) (by have := b.pos; omega)
  unfold SameValue at x y
  calc
    _ = (a.top * b.bottom) * c.bottom := by grind
    _ = (c.top * b.bottom) * a.bottom := by rw [x,← y]; grind
    _ = _ := by grind

theorem eq_if {x y : Canon} {a b : Fraction} (l : SameValue x.val a)
    (r : SameValue y.val b) (mid : SameValue a b) : x = y :=
  unique x y (trans (trans l mid) (Eq.symm r))

theorem addCong {x y a b : Fraction} (h : SameValue x a) (k : SameValue y b) :
    SameValue (qadd x y) (qadd a b) := by
  simp only [SameValue,qadd,Int.natCast_mul] at *
  grind

theorem mulCong {x y a b : Fraction} (h : SameValue x a) (k : SameValue y b) :
    SameValue (qmul x y) (qmul a b) := by
  simp only [SameValue,qmul,Int.natCast_mul] at *
  grind

theorem addVal {x y : Canon} {a b : Fraction} (h : SameValue x.val a) (k : SameValue y.val b) :
    SameValue (plus x y).val (qadd a b) :=
  trans (reduced_value _) (addCong h k)

theorem mulVal {x y : Canon} {a b : Fraction} (h : SameValue x.val a) (k : SameValue y.val b) :
    SameValue (times x y).val (qmul a b) :=
  trans (reduced_value _) (mulCong h k)

theorem reflV (x : Canon) : SameValue x.val x.val := rfl

def rationals : Semiring Canon where
  zero := whole 0
  one := whole 1
  add := plus
  mul := times
  assoc x y z := by
    apply eq_if (addVal (addVal (reflV x) (reflV y)) (reflV z))
      (addVal (reflV x) (addVal (reflV y) (reflV z)))
    simp only [SameValue,qadd,Int.natCast_mul]; grind
  comm x y := by
    apply eq_if (addVal (reflV x) (reflV y)) (addVal (reflV y) (reflV x))
    simp only [SameValue,qadd,Int.natCast_mul]; grind
  addZero x := by
    apply eq_if (addVal (reflV x) (reflV (whole 0))) (reflV x)
    simp [SameValue,qadd,whole]
  mulAssoc x y z := by
    apply eq_if (mulVal (mulVal (reflV x) (reflV y)) (reflV z))
      (mulVal (reflV x) (mulVal (reflV y) (reflV z)))
    simp only [SameValue,qmul,Int.natCast_mul]; grind
  mulOne x := by
    apply eq_if (mulVal (reflV x) (reflV (whole 1))) (reflV x)
    simp [SameValue,qmul,whole]
  oneMul x := by
    apply eq_if (mulVal (reflV (whole 1)) (reflV x)) (reflV x)
    simp [SameValue,qmul,whole]
  mulZero x := by
    apply eq_if (mulVal (reflV x) (reflV (whole 0))) (reflV (whole 0))
    simp [SameValue,qmul,whole]
  zeroMul x := by
    apply eq_if (mulVal (reflV (whole 0)) (reflV x)) (reflV (whole 0))
    simp [SameValue,qmul,whole]
  left x y z := by
    apply eq_if (mulVal (reflV x) (addVal (reflV y) (reflV z)))
      (addVal (mulVal (reflV x) (reflV y)) (mulVal (reflV x) (reflV z)))
    simp only [SameValue,qadd,qmul,Int.natCast_mul]; grind
  right x y z := by
    apply eq_if (mulVal (addVal (reflV x) (reflV y)) (reflV z))
      (addVal (mulVal (reflV x) (reflV z)) (mulVal (reflV y) (reflV z)))
    simp only [SameValue,qadd,qmul,Int.natCast_mul]; grind

theorem fractionLiteral (n : Nat) : rationals.numeral n = whole n := by
  refine rationals.agrees (fun i => whole i) rfl rfl ?_ n
  intro i j
  symm
  apply eq_if (addVal (reflV (whole i)) (reflV (whole j))) (reflV (whole (↑(i+j:Nat))))
  simp [SameValue,qadd,whole]

theorem faithful (n m : Nat) : rationals.numeral n = rationals.numeral m ↔ n = m := by
  rw [fractionLiteral,fractionLiteral]
  constructor
  · intro h
    have e := congrArg (fun x => x.val.top) h
    change (n : Int) = (m : Int) at e
    omega
  · intro h; rw [h]

example : (whole 0).val.bottom = 1 := rfl
example : (whole 1).val.bottom = 1 := rfl
example : reduce ⟨0,7,by decide⟩ = whole 0 := by
  apply unique; apply trans (reduced_value _); rfl
end RationalSemiring
