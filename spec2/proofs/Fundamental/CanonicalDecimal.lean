import Fundamental.DecimalLaws

/-! A reference algorithm for decimal normalisation. Eq uses num and Same is
full record equality. coeff : Int and places : Nat are unbounded. -/
namespace CanonicalDecimal
open BuiltinWidening DecimalLaws

def strip (c : Int) : Nat → Decimal
  | 0 => ⟨c,0⟩
  | n+1 =>
    if c = 0 then ⟨0,0⟩
    else if 10 ∣ c then strip (c / 10) n
    else ⟨c,n+1⟩

def canonical (x : Decimal) := strip x.coeff x.places

def Normal (x : Decimal) := x.places = 0 ∨ ¬ (10 ∣ x.coeff)

theorem algorithm (n : Nat) (c : Int) :
    num (strip c n) = num ⟨c,n⟩ ∧ Normal (strip c n) := by
  induction n generalizing c with
  | zero => exact ⟨rfl, Or.inl rfl⟩
  | succ n ih =>
    rw [strip]
    split
    next h =>
      subst c
      exact ⟨(zero_places 0).trans (zero_places _).symm,Or.inl rfl⟩
    next =>
      split
      next d =>
        have eq := (trailing_zero ⟨c/10,n⟩).1
        change num ⟨c / 10 * 10,n+1⟩ = num ⟨c/10,n⟩ at eq
        rw [Int.ediv_mul_cancel d] at eq
        exact ⟨(ih _).1.trans eq.symm,(ih _).2⟩
      next h => exact ⟨rfl,Or.inr h⟩

theorem preserves (x : Decimal) : num (canonical x) = num x :=
  (algorithm _ _).1
theorem normal (x : Decimal) : Normal (canonical x) :=
  (algorithm _ _).2

-- A representation with even one extra place must carry a removable ten.
theorem extra {x y : Decimal} (eq : num x = num y) (lt : y.places < x.places) :
    10 ∣ x.coeff := by
  have h := (val_iff x y).mp ((num_iff x y).mp eq)
  change x.coeff * ((10 ^ y.places : Nat) : Int) =
    y.coeff * ((10 ^ x.places : Nat) : Int) at h
  let k := x.places - (y.places + 1)
  have exp : x.places = (k + 1) + y.places := by unfold k; omega
  rw [exp, Nat.pow_add, Nat.pow_succ, Int.natCast_mul, Int.natCast_mul,
      ← Int.mul_assoc] at h
  have nz : 0 < (10 ^ y.places : Nat) := Nat.pow_pos (by decide)
  have e := Int.eq_of_mul_eq_mul_right (by omega) h
  refine ⟨y.coeff * ((10 ^ k : Nat) : Int),?_⟩
  rw [e]
  change y.coeff * (((10 ^ k : Nat) : Int) * 10) = _
  ac_rfl

theorem minimal {x y : Decimal} (h : Normal x) (eq : num x = num y) :
    x.places ≤ y.places := by
  rcases h with z|d
  · omega
  · exact Nat.le_of_not_lt (fun lt => d (extra eq lt))

theorem unique {x y : Decimal} (hx : Normal x) (hy : Normal y) (eq : num x = num y) :
    x = y := (same_num x y).mpr ⟨eq,Nat.le_antisymm (minimal hx eq) (minimal hy eq.symm)⟩

theorem fewest (x y : Decimal) (eq : num x = num y) :
    (canonical x).places ≤ y.places :=
  minimal (normal x) ((preserves x).trans eq)

theorem uniquely_shortest (x y : Decimal) (eq : num x = num y) :
    y = canonical x ↔ y.places ≤ (canonical x).places :=
  ⟨fun e => by rw [e]; exact Nat.le_refl _,fun le => (same_num _ _).mpr
    ⟨eq.symm.trans (preserves x).symm,Nat.le_antisymm le (fewest x y eq)⟩⟩

theorem fixed (x : Decimal) : canonical x = x ↔ Normal x :=
  ⟨fun h => h ▸ normal x,fun h => unique (normal x) h (preserves x)⟩

theorem idempotent (x : Decimal) : canonical (canonical x) = canonical x :=
  (fixed _).mpr (normal x)

theorem eq_iff_same (x y : Decimal) :
    num x = num y ↔ canonical x = canonical y := by
  constructor
  · intro e
    exact unique (normal x) (normal y) ((preserves x).trans (e.trans (preserves y).symm))
  · intro e
    rw [← preserves x,← preserves y,e]

theorem of_integer (i : Int) : canonical (integer i) = integer i := rfl
theorem of_zero (n : Nat) : canonical ⟨0,n⟩ = integer 0 :=
  ((eq_iff_same _ (integer 0)).mp (zero_places n)).trans (of_integer _)

theorem sign_symmetry (x : Decimal) : canonical (neg x) = neg (canonical x) := by
  apply unique (normal _)
  · simpa only [Normal,neg,Int.dvd_neg] using normal x
  · rw [preserves,num_iff,val_neg,val_neg,(num_iff _ _).mp (preserves x)]
end CanonicalDecimal

namespace CanonicalDecimal
open BuiltinWidening DecimalLaws

-- Uniqueness among all competing operations with both properties.
theorem characterization (f : Decimal → Decimal)
    (keep : ∀ x, num (f x) = num x)
    (short : ∀ x y, num x = num y → (f x).places ≤ y.places) :
    f = canonical := by
  funext x
  exact (uniquely_shortest x (f x) (keep x).symm).mpr
    (short x (canonical x) (preserves x).symm)

-- The reduced rational denominator tells exactly how many places suffice.
theorem denominator (x : Decimal) (n : Nat) :
    (canonical x).places ≤ n ↔ (value x).val.bottom ∣ 10 ^ n := by
  constructor
  · intro h
    have e := (num_iff _ _).mp (preserves x)
    have k := (representable (value x) (canonical x).places).mp
      ⟨(canonical x).coeff,e⟩
    obtain ⟨d, hd⟩ := k
    refine ⟨d * 10^(n - (canonical x).places),?_⟩
    rw [← Nat.mul_assoc,← hd,← Nat.pow_add,Nat.add_sub_of_le h]
  · intro h
    obtain ⟨c, hc⟩ := (representable (value x) n).mpr h
    exact fewest x ⟨c,n⟩ ((num_iff _ _).mpr hc.symm)

-- Canonical inputs need not give canonical results. For example
-- 0.5 + 0.5 has one retained place and 0.5 * 2 also gives 1.0.
theorem arithmetic_boundary :
    let h : Decimal := ⟨5,1⟩
    canonical h = h ∧ dadd h h = ⟨10,1⟩ ∧ dmul h (integer 2) = ⟨10,1⟩ ∧
    canonical (dadd h h) = integer 1 ∧ canonical (dmul h (integer 2)) = integer 1 :=
  ⟨rfl,rfl,rfl,rfl,rfl⟩

-- Numerical operations descend to the canonical representatives only
-- when the FINAL output is canonicalized too.
theorem operations (x y : Decimal) :
    canonical (dadd (canonical x) (canonical y)) = canonical (dadd x y) ∧
    canonical (dmul (canonical x) (canonical y)) = canonical (dmul x y) := by
  constructor
  · apply (eq_iff_same _ _).mp
    change add (num (canonical x)) (num (canonical y)) = add (num x) (num y)
    rw [preserves,preserves]
  · apply (eq_iff_same _ _).mp
    change mul (num (canonical x)) (num (canonical y)) = mul (num x) (num y)
    rw [preserves,preserves]

end CanonicalDecimal
