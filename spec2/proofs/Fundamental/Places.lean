import Fundamental.DecimalLaws
import Fundamental.DecimalSyntax
open BuiltinWidening DecimalLaws DecimalSyntax
namespace Places
-- Semiring numerals built from decimal zero and one by decimal addition.
-- Equality here is equality of the complete record, including places.
def direct : Nat → Decimal
  | 0 => integer 0
  | n+1 => dadd (direct n) (integer 1)

theorem record (n : Nat) : direct n = integer (Int.ofNat n) := by
  induction n with
  | zero => rfl
  | succ n ih => rw [direct,ih]; simp [integer,dadd]

theorem routes (n : Nat) :
    widen .nat .dec n = some (direct n) ∧
    widen .int .dec (Int.ofNat n) = some (direct n) ∧
    (direct n).coeff = Int.ofNat n ∧ (direct n).places = 0 := by
  rw [record]
  exact ⟨rfl,rfl,rfl,rfl⟩

theorem negative (n : Nat) :
    neg (direct n) = integer (-(Int.ofNat n)) := by rw [record]; rfl
theorem plus (x : Decimal) (n : Nat) :
    (dadd x (direct n)).places = x.places := by rw [record]; simp [integer,dadd]
theorem times (x : Decimal) (n : Nat) :
    (dmul x (direct n)).places = x.places := by rw [record]; rfl

-- A trailing fractional zero changes the representation for EVERY n.
theorem contrast (n : Nat) :
    let written : Decimal := ⟨(Int.ofNat n)*10,1⟩
    DecimalLaws.value written = DecimalLaws.value (direct n) ∧
    written ≠ direct n ∧
    ∀ x : Decimal, (dmul x written).places = (dmul x (direct n)).places + 1 := by
  rw [record]
  refine ⟨(val_iff _ _).mpr ?_,?_,fun _ => rfl⟩
  · simp [SameValue,asFraction,integer]
  · intro h
    exact Nat.noConfusion (congrArg Decimal.places h)

-- Interpret a magnitude in an independently fixed Dec context.
def asDec : Token → Option Decimal
  | .whole n => some (direct n)
  | .decimal n p => some ⟨Int.ofNat n,p⟩
  | .floating .. => none
theorem spelling (n p : Nat) :
    ∃ a b, a ≠ [] ∧ b.length = p ∧
      (parse (print a b none false)).bind asDec = some ⟨Int.ofNat n,p⟩ := by
  cases p with
  | zero =>
    obtain ⟨a,h,k⟩ := whole n
    refine ⟨a,[],h,rfl,?_⟩
    rw [k]
    simp [asDec,record,integer]
  | succ p =>
    obtain ⟨a,b,h,len,k⟩ := positivePlaces n (p+1) (by omega)
    exact ⟨a,b,h,len,by rw [k]; rfl⟩

theorem allDec (x : Decimal) :
    ∃ a b sign, a ≠ [] ∧ b.length = x.places ∧
      ((parse (print a b none false)).bind asDec).map
        (fun d => if sign = true then neg d else d) = some x := by
  obtain ⟨z,p⟩ := x
  cases z with
  | ofNat n =>
    obtain ⟨a,b,h,len,k⟩ := spelling n p
    exact ⟨a,b,false,h,len,by rw [k]; rfl⟩
  | negSucc n =>
    obtain ⟨a,b,h,len,k⟩ := spelling (n+1) p
    exact ⟨a,b,true,h,len,by rw [k]; rfl⟩
end Places
