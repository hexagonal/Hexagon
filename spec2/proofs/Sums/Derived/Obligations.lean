import Sums.Empty.Coverage
namespace Nominal
open Zero Zero.Data

-- P describes one strict payload per tag. Every abstract type variable,
-- opaque dependency or recursive cut is represented by an unknown.
variable {I : Type} (P : I → Zero.Data)
abbrev Payload (ρ : Nat → Type) (i : I) := Meaning ρ (P i)
abbrev Event (ρ : Nat → Type) := Sigma (Payload P ρ)

theorem noMissing (ρ : Nat → Type) (x : Event P ρ) : may (P x.1) :=
  possibleOfValue _ ρ x.2

-- An operation may require a payload, plus arbitrary further parameters,
-- and may produce any outcome, including a result that records a fault.
variable {ρ : Nat → Type} {B : Type}
abbrev OnLive (ρ : Nat → Type) (B : Type) :=
  (i : I) → may (P i) = true → Payload P ρ i → B

def extend (f : OnLive P ρ B) (x : Event P ρ) : B :=
  f x.1 (noMissing P ρ x) x.2

def restrict (f : Event P ρ → B) : OnLive P ρ B :=
  fun i _ x => f ⟨i,x⟩

theorem complete (f : Event P ρ → B) : extend P (restrict P f) = f := rfl
theorem retained (f : OnLive P ρ B) : restrict P (extend P f) = f := rfl

-- Binary methods use the same construction twice. No requirement for a
-- missing payload to have a dummy instance.
theorem agreement (f g : Event P ρ → Event P ρ → B)
    (h : ∀ i, may (P i) = true → ∀ j, may (P j) = true →
      ∀ x y, f ⟨i,x⟩ ⟨j,y⟩ = g ⟨i,x⟩ ⟨j,y⟩) : f = g := by
  funext a b
  exact h a.1 (noMissing P ρ a) b.1 (noMissing P ρ b) a.2 b.2

-- Removing an impossible case at declaration time is stable for all
-- later substitutions. Additional cases may die at an application.
theorem stillMissing (σ : Nat → Zero.Data) (i : I) (h : may (P i) = false)
    (τ : Nat → Type) : Meaning τ (subst σ (P i)) → False :=
  (universallyEmpty _).mp (staysEmpty _ σ h) τ

def allSlots (ok : I → Prop) := ∀ i, ok i
def declared (ok : I → Prop) := ∀ i, may (P i) = true → ok i
def specialised (σ : Nat → Zero.Data) (ok : I → Prop) :=
  ∀ i, may (subst σ (P i)) = true → ok i

theorem evidenceChain (ok : I → Prop) (σ : Nat → Zero.Data) :
    (allSlots ok → declared P ok) ∧ (declared P ok → specialised P σ ok) := by
  refine ⟨fun h i _ => h i, ?_⟩
  intro h i e
  apply h i
  cases k : may (P i) with
  | true => rfl
  | false => rw [staysEmpty _ σ k] at e; contradiction

-- Aggregate ok stands for every actual slot obligation of the tag.
-- The fixed case has Never and a function. The generic case has a
-- parameter and a function. Tag false is an ordinary live alternative.
def fixed : Bool → Zero.Data
  | false => unit
  | true => both never (unknown 1)
def generic : Bool → Zero.Data
  | false => unit
  | true => both (unknown 0) (unknown 1)
def okTag (b : Bool) := b = false
def close : Nat → Zero.Data := fun n => if n = 0 then never else unknown n

theorem firstGap : ¬ allSlots okTag ∧ declared fixed okTag := by
  constructor
  · intro h; exact Bool.noConfusion (h true)
  · intro i hi; cases i <;> simp_all [okTag,may,fixed,possible]

theorem secondGap : ¬ declared generic okTag ∧ specialised generic close okTag := by
  constructor
  · intro h; exact Bool.noConfusion (h true rfl)
  · intro i hi; cases i <;> simp_all [generic,okTag,subst,may,possible,close]

-- Vacuous operation implementations need a value of the empty type.
theorem onNever (X : Type) : ∃ f : Empty → X, ∀ g : Empty → X, g = f :=
  ⟨Empty.elim,fun _ => by funext x; cases x⟩
theorem noZero : ¬ Nonempty (Unit → Empty) := by
  rintro ⟨f⟩; exact Empty.elim (f ())

-- Raw empty slot, optional empty slot and a function returning Empty.
#guard !(may (both never (unknown 1)))
#guard may (either unit never)
#guard may (unknown 0)
#guard !(may (both (either never never) (unknown 1)))
#guard may (either never (unknown 1))
end Nominal
