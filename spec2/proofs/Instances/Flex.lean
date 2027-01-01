import Constraints.Evidence
namespace ConstraintStudy
namespace Flex
open Visible Shape

-- A head with two independent parameters can only leave a conjunction
-- of separate tests on them (after all their own reductions).
def Separate {X Y : Type} (r : X → Y → Prop) :=
  ∃ (p : X → Prop) (q : Y → Prop), ∀ x y, r x y ↔ p x ∧ q y
def Mix {X Y : Type} (r : X → Y → Prop) :=
  ∀ x y u v, r x y → r u v → r x v

theorem rectangle {X Y : Type} (r : X → Y → Prop) : Separate r ↔ Mix r := by
  constructor
  · rintro ⟨p,q,h⟩ x y u v h₁ h₂
    exact (h x v).mpr ⟨((h x y).mp h₁).1,((h u v).mp h₂).2⟩
  · intro m
    refine ⟨fun x => ∃ y, r x y,fun y => ∃ x, r x y,?_⟩
    intro x y
    constructor
    · exact fun h => ⟨⟨y,h⟩,⟨x,h⟩⟩
    · rintro ⟨⟨v,h⟩,⟨u,k⟩⟩
      exact m x v u y h k

theorem diagonal {X : Type} (a b : X) (ne : a ≠ b) : ¬ Separate (@Eq X) := by
  intro h; exact ne ((rectangle _).mp h a a b b rfl rfl)

-- Distinct ground heads. Neither overlaps or depends on side conditions.
-- Ranks 0,1,2 model the Nat, Int, Dec fragment.
def cross (x y : Nat) := (x = 1 ∧ y = 2) ∨ (x = 2 ∧ y = 1)
theorem disjoint (x y : Nat) :
    ¬ ((x = 1 ∧ y = 2) ∧ (x = 2 ∧ y = 1)) := by omega

theorem correlated : ¬ Separate cross := by
  intro h
  have k := (rectangle _).mp h 1 2 2 1 (Or.inl ⟨rfl,rfl⟩) (Or.inr ⟨rfl,rfl⟩)
  unfold cross at k; omega

def least (r : Nat → Nat → Prop) (x y : Nat) :=
  r x y ∧ ∀ u v, r u v → x ≤ u ∧ y ≤ v

theorem noLeast : ¬ ∃ x y, least cross x y := by
  rintro ⟨x,y,h,k⟩
  have a := k 1 2 (Or.inl ⟨rfl,rfl⟩)
  have b := k 2 1 (Or.inr ⟨rfl,rfl⟩)
  unfold cross at h; omega

-- Even unary ground heads change a successful answer under table growth
-- if lookup is allowed to choose a fresh argument's widening.
def first (r : Nat → Prop) (n : Nat) := r n ∧ ∀ x, r x → n ≤ x
theorem grows :
    (∀ n : Nat, n = 2 → n = 2 ∨ n = 1) ∧
    first (· = 2) 2 ∧ first (fun n => n = 2 ∨ n = 1) 1 ∧
    ¬ first (fun n => n = 2 ∨ n = 1) 2 := by
  unfold first; exact ⟨fun _ h => Or.inl h, ⟨rfl,by intros; omega⟩,
    ⟨Or.inr rfl,by intros; omega⟩,fun h => (by have := h.2 1 (Or.inr rfl); omega)⟩

-- An open qualified scheme with the *whole* predicate works. The guard
-- is checked after substitution. No search, no partial matching.
def pair (x y : Shape) := app (app (atom 9) x) y
def tag : Shape → Option Nat
  | .app (.app (.atom 9) (.atom 1)) (.atom 2) => some 10
  | .app (.app (.atom 9) (.atom 2)) (.atom 1) => some 20
  | _ => none

theorem exact (x y : Nat) :
    (tag (pair (atom x) (atom y))).isSome = true ↔ cross x y := by
  unfold pair tag cross; split <;> simp_all <;> grind

-- For arbitrary disjoint or deterministic *final* tests, a deferred
-- predicate on the whole term factors through the existing MGU.
theorem residual {ps : Equations} {σ : Sub}
    (best : ∀ ρ, solves ρ ps → act ρ ∘ σ = ρ)
    (test : Shape → Option Nat) (t : Shape) (ρ : Sub) (ok : solves ρ ps) :
    test (act ρ (act σ t)) = test (act ρ t) := by
  rw [←comp,best ρ ok]

-- Check a known application against two closed heads by equality.
-- Success survives new disjoint entries.
def extend (old : Shape → Option Nat) (fresh : Shape → Option Nat) (s : Shape) :=
  match old s with
  | some n => some n
  | none => fresh s

theorem stable {old fresh : Shape → Option Nat}
    (apart : ∀ s n, old s = some n → fresh s = none)
    {s : Shape} {n : Nat} (hit : old s = some n) :
    extend old fresh s = some n ∧ extend fresh old s = some n := by
  simp [extend,hit,apart s n hit]

-- Committing to a provider before the subject is fixed cannot commute
-- with every filling when the provider depends on that filling.
theorem noEarlyChoice : ¬ ∃ provider, ∀ x y : Nat, cross x y →
    tag (pair (atom x) (atom y)) = some provider := by
  rintro ⟨p,h⟩
  have a : some 10 = some p := h 1 2 (Or.inl ⟨rfl,rfl⟩)
  have b : some 20 = some p := h 2 1 (Or.inr ⟨rfl,rfl⟩)
  grind
end Flex
end ConstraintStudy
