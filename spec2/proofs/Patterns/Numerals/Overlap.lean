import Fundamental.NumeralValues
namespace Overlap
open NumeralValues

-- A genuine model of the existing semiring laws, as a proof witness only.
-- This does not propose a numeric instance for Hexagon Bool.
def saturating : Semiring Bool where
  zero := false
  one := true
  add := (· || ·)
  mul := (· && ·)
  assoc := by decide
  comm := by decide
  addZero := by decide
  mulAssoc := by decide
  mulOne := by decide
  oneMul := by decide
  mulZero := by decide
  zeroMul := by decide
  left := by decide
  right := by decide

theorem positive (n : Nat) : saturating.numeral (n+1) = true := by
  rw [Semiring.numeral]
  exact Bool.or_true _
theorem overlap : saturating.numeral 1 = saturating.numeral 8 := rfl
theorem zero_and_one (x : Bool) : x = saturating.numeral 0 ∨ x = saturating.numeral 1 := by
  cases x <;> decide

-- A mathematical natural as index, interpreted in a chosen carrier.
-- Generic zero and positive tests require no conversion from stored Nat.
def compareAt {A : Type} (s : Semiring A) (eq : A → A → Bool) (x : A) (n : Nat) :=
  eq x (s.numeral n)
theorem agrees_with_embedding {A : Type} (s : Semiring A)
    (eq : A → A → Bool) (f : Nat → A) (z : f 0 = s.zero) (o : f 1 = s.one)
    (a : ∀ i j, f (i+j) = s.add (f i) (f j)) (x : A) (n : Nat) :
    compareAt s eq x n = eq x (f n) := by
  rw [compareAt,s.agrees f z o a n]

-- Abstract a fixed position by the answers to named pure tests.
-- The interpretation may identify different tests. No disjointness needed.
abbrev Pattern (K : Type) := (K → Bool) → Bool
variable {K A : Type}
def shadow (prior p : Pattern K) := ∀ env, p env → prior env
def complete (p : Pattern K) := ∀ env, p env
def atKey (k : K) : Pattern K := fun env => env k
def literals (ks : List K) : Pattern K := fun env => ks.any env

theorem preserves_shadow (prior p : Pattern K) (h : shadow prior p)
    (realise : A → K → Bool) (x : A) : p (realise x) → prior (realise x) :=
  h (realise x)
theorem preserves_complete (p : Pattern K) (h : complete p)
    (realise : A → K → Bool) (x : A) : p (realise x) := h (realise x)
theorem needs_fallback (ks : List K) : ¬ complete (literals ks) := by
  intro h
  have := h (fun _ => false)
  simp [literals] at this
theorem exact_repetition [DecidableEq K] (ks : List K) (k : K) :
    shadow (literals ks) (atKey k) ↔ k ∈ ks := by
  constructor
  · intro h
    have r := h (fun j => decide (j = k)) (by simp [atKey])
    simpa [literals] using r
  · intro hk env hit
    exact List.any_eq_true.mpr ⟨k,hk,hit⟩

-- A compiler that treats two different indices as disjoint may reorder.
-- This changes a normally returning answer for the lawful semiring above.
def first (ks : List K) (env : K → Bool) := ks.find? env
theorem order_matters :
    let env := compareAt saturating (· == ·) true
    first [1,8] env = some 1 ∧ first [8,1] env = some 8 := by decide

theorem modulus :
    first [1,8] (fun n => 8 % 7 == n % 7) = some 1 ∧
    first [1,8] (fun n => 8 % 11 == n % 11) = some 8 := by decide

-- Any finite list of whole numerals at Nat misses a value.
theorem nat_gap (ks : List Nat) : ∃ n, n ∉ ks := by
  refine ⟨ks.sum+1, ?_⟩
  suffices ∀ m ∈ ks, m ≤ ks.sum by
    intro e
    have := this _ e
    omega
  intro m h
  induction ks with
  | nil => contradiction
  | cons x xs ih =>
    simp only [List.mem_cons] at h
    simp only [List.sum_cons]
    rcases h with rfl | h
    · omega
    · have := ih h
      omega

end Overlap
