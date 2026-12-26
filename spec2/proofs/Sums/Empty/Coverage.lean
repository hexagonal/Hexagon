import Sums.Empty.Inference
import Sums.Empty.Values
namespace Zero

-- A finite visible algebraic description. "unknown" also stands for
-- an opaque representation, a closure or a cut recursive dependency.
inductive Data where
  | never | unit | unknown (i : Nat)
  | both (a b : Data)
  | either (a b : Data)
  deriving Repr, DecidableEq

open Data
def Meaning (ρ : Nat → Type) : Data → Type
  | never => Empty
  | unit => Unit
  | unknown i => ρ i
  | both a b => Meaning ρ a × Meaning ρ b
  | either a b => Sum (Meaning ρ a) (Meaning ρ b)

def possible (ρ : Nat → Bool) : Data → Bool
  | never => false
  | unit => true
  | unknown i => ρ i
  | both a b => possible ρ a && possible ρ b
  | either a b => possible ρ a || possible ρ b

def may := possible (fun _ => true)

-- Summarise a parameterised data declaration once. Evaluate its
-- summary on the argument bits instead of unfolding value trees.
def subst (σ : Nat → Data) : Data → Data
  | never => never
  | unit => unit
  | unknown i => σ i
  | both a b => both (subst σ a) (subst σ b)
  | either a b => either (subst σ a) (subst σ b)

theorem evaluateSummary (t : Data) (σ : Nat → Data) (ρ : Nat → Bool) :
    possible ρ (subst σ t) = possible (fun i => possible ρ (σ i)) t := by
  induction t <;> simp_all [possible,subst]

theorem monotoneMay (t : Data) (ρ τ : Nat → Bool) (h : ∀ i, ρ i → τ i) :
    possible ρ t → possible τ t := by
  induction t with
  | never => simp [possible]
  | unit => simp [possible]
  | unknown i => exact h i
  | both a b ha hb => simp [possible]; exact fun x y => ⟨ha x,hb y⟩
  | either a b ha hb => simp [possible]; exact Or.imp ha hb

theorem staysEmpty (t : Data) (σ : Nat → Data) (e : may t = false) :
    may (subst σ t) = false := by
  unfold may at *
  rw [evaluateSummary]
  apply Bool.eq_false_iff.mpr
  intro h
  have bad := monotoneMay t _ (fun _ => true) (fun _ _ => rfl) h
  simp [e] at bad

theorem possibleOfValue (t : Data) (ρ : Nat → Type) (x : Meaning ρ t) : may t := by
  induction t with
  | never => exact Empty.elim x
  | unknown => rfl
  | unit => rfl
  | both a b ha hb => exact Bool.and_eq_true_iff.mpr ⟨ha x.1,hb x.2⟩
  | either a b ha hb =>
    cases x with
    | inl v => exact Bool.or_eq_true_iff.mpr (.inl (ha v))
    | inr v => exact Bool.or_eq_true_iff.mpr (.inr (hb v))

-- Give all unknown leaves one value. No search for realistic values
-- or proof of inhabitance of an abstract Hexagon type is required.
theorem witness (t : Data) (h : may t) : Nonempty (Meaning (fun _ => Unit) t) := by
  induction t with
  | never => contradiction
  | unit => exact ⟨()⟩
  | unknown => exact ⟨()⟩
  | both a b ha hb =>
    obtain ⟨u,v⟩ := Bool.and_eq_true_iff.mp h
    obtain ⟨x⟩ := ha u; obtain ⟨y⟩ := hb v; exact ⟨(x,y)⟩
  | either a b ha hb =>
    rcases Bool.or_eq_true_iff.mp h with l|r
    · obtain ⟨x⟩ := ha l; exact ⟨.inl x⟩
    · obtain ⟨x⟩ := hb r; exact ⟨.inr x⟩

theorem universallyEmpty (t : Data) :
    may t = false ↔ ∀ ρ, Meaning ρ t → False := by
  constructor
  · intro e ρ x; have h := possibleOfValue t ρ x; simp [e] at h
  · intro no
    apply Bool.eq_false_iff.mpr
    intro h; obtain ⟨x⟩ := witness t h; exact no _ x

-- A residual per tag after ordinary matching. An unguarded whole case
-- leaves never. A possibly failing guard cannot discard its input.
def accepts (rest : List Data) := rest.all (fun t => !may t)
theorem coverage (rest : List Data) :
    accepts rest ↔ ∀ t ∈ rest, ∀ ρ, Meaning ρ t → False := by
  simp [accepts,List.all_eq_true,universallyEmpty]

theorem stableCoverage (rest : List Data) (σ : Nat → Data) (h : accepts rest) :
    accepts (rest.map (subst σ)) := by
  simp only [accepts,List.all_eq_true,Bool.not_eq_true'] at *
  intro t mem
  obtain ⟨a,m,rfl⟩ := List.mem_map.mp mem
  exact staysEmpty a σ (h a m)

def outcome := either (unknown 0) (unknown 1)
def opt (a : Data) := either unit a
def omittedFailure (e : Data) := accepts [never,e]
theorem singleSurvivor (e : Data) : omittedFailure e ↔ may e = false := by
  simp [omittedFailure,accepts,may,possible]

-- The inputs to coverage are types, never constructor expressions.
#guard !may never
#guard may unit
#guard may (opt never)
#guard !may (both (unknown 0) never)
#guard !may (either never (both never unit))
#guard omittedFailure never
#guard !omittedFailure unit
#guard !omittedFailure (unknown 1)
#guard !omittedFailure (opt never)
#guard omittedFailure (both (unknown 1) never)
#guard !accepts [unit,never]
#guard accepts []
#guard possible (fun i => i == 0) outcome
#guard !possible (fun _ => false) outcome
#guard !may (subst (fun _ => never) outcome)

-- Tight link to the ordinary inference result for the smaller
-- product fragment in Inference.lean. Only an already solved input
-- is inspected. Any two principal solutions agree on this decision.
open Visible Shape
def Best (ps : Equations) (σ : Sub) :=
  solves σ ps ∧ ∀ ρ, solves ρ ps → ∀ i, act ρ (σ i) = ρ i

theorem principalTest (ps : Equations) (σ : Sub) (p : Best ps σ) (t : Shape) :
    dead (act σ t) ↔ ∀ ρ, solves ρ ps → dead (act ρ t) := by
  constructor
  · intro h ρ m
    have k := stableDead _ ρ h
    rw [←comp,show act ρ ∘ σ = ρ from funext (p.2 ρ m)] at k
    exact k
  · exact fun all => all σ p.1

theorem independent (ps : Equations) (σ τ : Sub) (p : Best ps σ) (q : Best ps τ)
    (t : Shape) : dead (act σ t) = dead (act τ t) := by
  exact Bool.eq_iff_iff.mpr ((principalTest _ _ p _).trans (principalTest _ _ q _).symm)
end Zero

namespace Zero
open Data
-- An independent model of ordered matching on whole alternative tags.
-- Finite tag type I in applications. A predicate on I also represents
-- wildcard and disjunctive tag tests. Subpattern coverage is external.
structure Arm (I : Type) where
  test : I → Bool
  guarded : Bool

variable {I : Type}
def guaranteed (a : Arm I) (i : I) := a.test i && !a.guarded
def handles (as : List (Arm I)) (i : I) := as.any (fun a => guaranteed a i)
def complete (P : I → Data) (as : List (Arm I)) :=
  ∀ i, may (P i) → handles as i

-- Parameterise by the result of the guard on this particular payload.
-- Only normal hit/miss paths are modelled. A guard may also abort,
-- which cannot cause a normal fallthrough to any subsequent arm.
def dispatch (i : I) (guard : Arm I → Bool) : List (Arm I) → Option (Arm I)
  | [] => none
  | a::as => if a.test i && (!a.guarded || guard a) then some a else dispatch i guard as

theorem totalOnValues (P : I → Data) (as : List (Arm I)) (ok : complete P as)
    (ρ : Nat → Type) (v : Sigma (fun i => Meaning ρ (P i))) (g : Arm I → Bool) :
    dispatch v.1 g as ≠ none := by
  have hit := ok v.1 (possibleOfValue _ ρ v.2)
  clear ok
  induction as with
  | nil => contradiction
  | cons a as ih =>
    rw [dispatch]
    split
    · simp
    · rename_i miss
      apply ih
      simp only [handles,List.any_cons,Bool.or_eq_true] at hit ⊢
      rcases hit with h|h
      · have z := Bool.and_eq_true_iff.mp h
        exact False.elim (miss (Bool.and_eq_true_iff.mpr ⟨z.1,Bool.or_eq_true_iff.mpr (.inl z.2)⟩))
      · exact h

theorem failedGuards (as : List (Arm I)) (i : I) :
    (dispatch i (fun _ => false) as).isSome = handles as i := by
  induction as with
  | nil => rfl
  | cons a as ih =>
    simp only [dispatch,handles,List.any_cons,guaranteed,Bool.or_false] at *
    split <;> simp_all

-- Exact for independent unknown leaves and arbitrary guards on whole
-- cases. No claim about the feasibility of real user predicates.
theorem completeness (P : I → Data) (as : List (Arm I)) :
    complete P as ↔ ∀ ρ, ∀ v : Sigma (fun i => Meaning ρ (P i)),
      ∀ g, dispatch v.1 g as ≠ none := by
  constructor
  · exact totalOnValues P as
  · intro all i ok
    obtain ⟨x⟩ := witness _ ok
    rw [←failedGuards,Option.isSome_iff_ne_none]
    exact all _ ⟨i,x⟩ (fun _ => false)

-- One exhaustive whole-tag test is exactly the let-pattern criterion.
def firstOnly : Arm Bool := ⟨id,false⟩
def payload (a e : Data) (k : Bool) := if k then a else e
theorem destructure (a e : Data) :
    complete (payload a e) [firstOnly] ↔ may e = false := by
  simp [complete,Bool.forall_bool,payload,firstOnly,handles,guaranteed]

def conditioned : Arm Bool := ⟨id,true⟩
theorem guardInsufficient :
    ¬ complete (payload unit never) [conditioned] := by
  intro ok
  have bad := ok true rfl
  contradiction

-- If a generic match is accepted, later specialisation never requires
-- new arms. An explicit old arm can become unnecessary.
theorem specialization (P : I → Data) (as : List (Arm I)) (σ : Nat → Data)
    (ok : complete P as) : complete (fun i => subst σ (P i)) as := by
  intro i h
  apply ok
  cases e : may (P i) with
  | true => rfl
  | false => simp [staysEmpty (P i) σ e] at h

#guard handles [firstOnly] true
#guard !handles [firstOnly] false
#guard !handles [conditioned] true
#guard (dispatch true (fun _ => true) [conditioned]).isSome
#guard !(dispatch true (fun _ => false) [conditioned]).isSome
#guard (dispatch true (fun _ => false) [conditioned,firstOnly]).isSome
end Zero
