import Matching.Coverage.Shapes
namespace Check
open Visible

-- 'wins' is the arm pattern, before checking its guard.
abbrev Test := Trace → Bool
structure Row where
  wins : Test
  guarded : Bool

def covers (rows : List Row) (z : Trace) :=
  rows.any (fun a => a.wins z && !a.guarded)

def gap (f : Form) (k : Shape → Bool) (rows : List Row) (test : Test) :=
  (shapes f).find? (fun z => live k z && test z && !covers rows z)
def anyValue : Test := fun _ => true
def structural : Shape → Bool := fun _ => true
def admitted (σ : Sub) (t : Shape) := !dead (act σ t)
def exhaustive (f : Form) (k : Shape → Bool) (rows : List Row) : Prop :=
  gap f k rows anyValue = none
def shadowed (f : Form) (rows : List Row) (p : Test) : Prop :=
  gap f structural rows p = none

theorem gap_iff (f : Form) (k : Shape → Bool) (rows : List Row) (p : Test) :
    gap f k rows p = none ↔ ∀ x : Value k f, p (trace f x) → covers rows (trace f x) := by
  rw [gap,List.find?_eq_none]
  constructor
  · intro no x hx
    obtain ⟨m,l⟩ := drawn f x
    have h := no _ m
    simpa [l,hx] using h
  · intro ok z hz h
    simp only [Bool.and_eq_true,Bool.not_eq_true'] at h
    obtain ⟨x,rfl⟩ := realised f z hz h.1.1
    have := ok x h.1.2
    simp_all

theorem concrete_gap {f : Form} {k : Shape → Bool} {rows : List Row} {p : Test}
    {z : Trace} (h : gap f k rows p = some z) :
    (∃ x : Value k f, trace f x = z) ∧ p z ∧ covers rows z = false := by
  unfold gap at h
  have hz := List.find?_some h
  simp only [Bool.and_eq_true,Bool.not_eq_true'] at hz
  exact ⟨realised f z (List.mem_of_find?_eq_some h) hz.1.1,hz.1.2,hz.2⟩

theorem no_gap_refines {k l : Shape → Bool} {f : Form} {rows : List Row} {p : Test}
    (h : ∀ t, l t → k t) (ok : gap f k rows p = none) :
    gap f l rows p = none := by
  rw [gap_iff] at ok ⊢
  intro x
  obtain ⟨m,yes⟩ := drawn f x
  obtain ⟨y,e⟩ := realised f _ m (refine_live h _ yes)
  rw [←e]
  exact ok y

theorem shadow_sound {f : Form} {rows : List Row} {p : Test}
    (h : shadowed f rows p) (k : Shape → Bool) :
    ∀ x : Value k f, p (trace f x) → covers rows (trace f x) :=
  (gap_iff ..).mp (no_gap_refines (fun _ _ => rfl) h)

-- Every guard may run only after pattern success. Only the possibility
-- of falling off the end is modelled here. An abnormal exit cannot fall off.
def falls (z : Trace) (pass : Row → Bool) : List Row → Bool
  | [] => true
  | a::rest => !(a.wins z && (!a.guarded || pass a)) && falls z pass rest

theorem all_fail (z : Trace) (rs : List Row) :
    falls z (fun _ => false) rs = !covers rs z := by
  induction rs <;> simp_all [falls,covers]

theorem cannot_fall (z : Trace) (rs : List Row) (pass : Row → Bool)
    (ok : covers rs z) : falls z pass rs = false := by
  induction rs with
  | nil => simp [covers] at ok
  | cons a rs ih =>
    simp only [covers,List.any_cons,Bool.or_eq_true] at ok
    rcases ok with h | h
    · simp only [Bool.and_eq_true] at h
      simp [falls,h.1,h.2]
    · simp [falls,ih h]

theorem exact_coverage (f : Form) (k : Shape → Bool) (rs : List Row) :
    exhaustive f k rs ↔ ∀ x : Value k f, ∀ pass, falls (trace f x) pass rs = false := by
  rw [exhaustive,gap_iff]
  constructor
  · exact fun ok x pass => cannot_fall _ _ pass (ok x rfl)
  · intro ok x _
    simpa [all_fail] using ok x (fun _ => false)

def Best (ps : Equations) (σ : Sub) :=
  solves σ ps ∧ ∀ ρ, solves ρ ps → ∀ i, act ρ (σ i) = ρ i

theorem principal_check (ps : Equations) (σ : Sub) (best : Best ps σ)
    (f : Form) (rows : List Row) :
    exhaustive f (admitted σ) rows ↔
    ∀ ρ, solves ρ ps → exhaustive f (admitted ρ) rows := by
  constructor
  · intro ok ρ sol
    apply no_gap_refines _ ok
    intro t h
    unfold admitted at *
    cases e : dead (act σ t) with
    | false => rfl
    | true =>
      have b := stable _ ρ e
      rw [←comp,show act ρ ∘ σ = ρ from funext (best.2 ρ sol)] at b
      simp [b] at h
  · exact fun all => all σ best.1

theorem independent (ps : Equations) (σ τ : Sub) (s : Best ps σ) (t : Best ps τ)
    (f : Form) (rows : List Row) :
    exhaustive f (admitted σ) rows ↔ exhaustive f (admitted τ) rows :=
  (principal_check ps σ s f rows).trans (principal_check ps τ t f rows).symm

-- An actual use of the checked first-order unifier. No new equations.
def check (ps : Equations) (f : Form) (rs : List Row) : Prop :=
  match solve ps with
  | .impossible _ => False
  | .ok σ _ _ => exhaustive f (admitted σ) rs

theorem solver_check (ps : Equations) (f : Form) (rs : List Row) :
    check ps f rs ↔ (∃ ρ, solves ρ ps) ∧
      ∀ ρ, solves ρ ps → exhaustive f (admitted ρ) rs := by
  unfold check
  cases solve ps with
  | impossible bad =>
    exact ⟨False.elim,fun ⟨⟨ρ,h⟩,_⟩ => bad ρ h⟩
  | ok σ sol best =>
    change exhaustive f (admitted σ) rs ↔ _
    rw [principal_check ps σ ⟨sol,best⟩]
    exact ⟨fun h => ⟨⟨σ,sol⟩,h⟩,And.right⟩

end Check
