import Foundations.Unifier
namespace FixedSource
open Visible Shape

-- An already scoped rank-one body. Ordinary function structure, shared
-- parameters, and written commitments give the first set of equations.
-- Directed argument edges are separate. No edge can justify its own view.
abbrev Relation := Nat → Nat → Bool
def forced (facts : Equations) (s : Shape) (i : Nat) :=
  ∀ ρ, solves ρ facts → act ρ s = atom i
def permitted (w : Relation) (facts : Equations) (s t : Shape) :=
  ∃ i j, forced facts s i ∧ forced facts t j ∧ w i j = true

def fits (w : Relation) (facts : Equations) (ρ : Sub) : Equations → Prop
  | [] => True
  | (s,t)::es => (act ρ s = act ρ t ∨ permitted w facts s t) ∧ fits w facts ρ es
def legal (w : Relation) (facts edges : Equations) (ρ : Sub) :=
  solves ρ facts ∧ fits w facts ρ edges

def view (w : Relation) : Shape → Shape → Bool
  | atom i, atom j => w i j
  | _, _ => false

def keep (w : Relation) (σ : Sub) : Equations → Equations
  | [] => []
  | (s,t)::es =>
    if view w (act σ s) (act σ t) then keep w σ es else (s,t)::keep w σ es

theorem through (ρ σ : Sub) (h : ∀ i, act ρ (σ i) = ρ i) (s : Shape) :
    act ρ (act σ s) = act ρ s := by
  rw [← comp, show act ρ ∘ σ = ρ from funext h]

theorem classify {facts : Equations} {σ : Sub}
    (good : solves σ facts) (best : ∀ ρ, solves ρ facts → ∀ i, act ρ (σ i) = ρ i)
    (w : Relation) (s t : Shape) :
    view w (act σ s) (act σ t) = true ↔ permitted w facts s t := by
  have known (x : Shape) (i : Nat) : forced facts x i ↔ act σ x = atom i := by
    refine ⟨fun h => h σ good, fun h ρ ok => ?_⟩
    rw [← through ρ σ (best ρ ok) x,h]; rfl
  unfold permitted
  simp only [known]
  cases act σ s <;> cases act σ t <;> simp [view]

theorem exactEdges {facts : Equations} {σ : Sub}
    (good : solves σ facts) (best : ∀ ρ, solves ρ facts → ∀ i, act ρ (σ i) = ρ i)
    (w : Relation) (ρ : Sub) (edges : Equations) :
    fits w facts ρ edges ↔ solves ρ (keep w σ edges) := by
  induction edges with
  | nil => rfl
  | cons edge es ih =>
    obtain ⟨s,t⟩ := edge
    simp only [fits,keep,← classify good best,ih]
    split <;> simp_all only [solves, or_true, true_and, or_false, Bool.false_eq_true]

theorem appendEq (ρ : Sub) (xs ys : Equations) :
    solves ρ (xs ++ ys) ↔ solves ρ xs ∧ solves ρ ys := by
  induction xs with
  | nil => simp [solves]
  | cons p xs ih => cases p; simp [solves,ih,and_assoc]

inductive Decision (w : Relation) (facts edges : Equations) where
  | ok (σ : Sub) (good : legal w facts edges σ)
      (best : ∀ ρ, legal w facts edges ρ → ∀ i, act ρ (σ i) = ρ i)
  | reject (noSolution : ∀ ρ, ¬ legal w facts edges ρ)

-- Two terminating unifications. The second cannot affect classification.
def infer (w : Relation) (facts edges : Equations) : Decision w facts edges :=
  match solve facts with
  | .impossible bad => .reject fun ρ h => bad ρ h.1
  | .ok σ good best =>
    let same : ∀ ρ, legal w facts edges ρ ↔ solves ρ (facts ++ keep w σ edges) :=
      fun ρ => by rw [appendEq,legal,exactEdges good best]
    match solve (facts ++ keep w σ edges) with
    | .impossible bad => .reject fun ρ h => bad ρ ((same ρ).mp h)
    | .ok τ h m => .ok τ ((same τ).mpr h) fun ρ a => m ρ ((same ρ).mp a)

def denotes (w : Relation) (facts edges : Equations) (face t : Shape) :=
  ∃ ρ, legal w facts edges ρ ∧ act ρ face = t
def scheme (p t : Shape) := ∃ δ, act δ p = t

theorem specialised {w : Relation} {facts edges : Equations} {σ : Sub}
    (good : legal w facts edges σ) (δ : Sub) :
    legal w facts edges (act δ ∘ σ) := by
  have eqs (xs : Equations) (h : solves σ xs) : solves (act δ ∘ σ) xs := by
    induction xs with
    | nil => trivial
    | cons p xs ih =>
      obtain ⟨s,t⟩ := p
      exact ⟨by rw [comp, comp, h.1], ih h.2⟩
  refine ⟨eqs facts good.1, ?_⟩
  have h := good.2
  clear good
  induction edges with
  | nil => trivial
  | cons p es ih =>
    obtain ⟨s,t⟩ := p
    refine ⟨h.1.imp_left (fun e => ?_),ih h.2⟩
    rw [comp,comp,e]

-- Top-level pure function, all remaining free variables generalisable.
theorem principal (w : Relation) (facts edges : Equations) (face : Shape) :
    (∀ t, ¬ denotes w facts edges face t) ∨
    ∃ p, ∀ t, denotes w facts edges face t ↔ scheme p t := by
  cases infer w facts edges with
  | reject h =>
    left; rintro _ ⟨ρ,ok,_⟩; exact h ρ ok
  | ok σ good best =>
    right; refine ⟨act σ face, fun t => ?_⟩
    constructor
    · rintro ⟨ρ,h,rfl⟩
      exact ⟨ρ,through ρ σ (best ρ h) face⟩
    · rintro ⟨δ,rfl⟩
      exact ⟨_,specialised good δ,comp δ σ face⟩
end FixedSource
