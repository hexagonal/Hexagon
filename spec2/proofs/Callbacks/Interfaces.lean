import Callbacks.Destinations
namespace CallStudy
namespace Interfaces
open Visible Visible.Shape Principal

-- A rigid nominal head applied to an ordered list of type arguments.
-- The internal spine is right nested and has an explicit terminator.
def spine : List Shape → Shape
  | [] => atom 0
  | x::xs => app x (spine xs)
def nominal (tag : Nat) (xs : List Shape) := app (atom tag) (spine xs)
theorem spineMap (ρ xs) : act ρ (spine xs) = spine (xs.map (act ρ)) := by
  induction xs <;> simp_all [act,spine]
theorem spineInj (xs ys) : spine xs = spine ys ↔ xs = ys := by
  induction xs generalizing ys <;> cases ys <;> simp_all [spine]
theorem matching (ρ k j xs ys) :
    act ρ (nominal k xs) = act ρ (nominal j ys) ↔
    k = j ∧ xs.map (act ρ) = ys.map (act ρ) := by
  simp [nominal,act,spineMap,spineInj]

-- Every slot expression mentions only the declared parameters.
-- Different substitutions meeting one fixed result must agree on all slots.
theorem agreesOn (σ τ : Sub) (s : Shape) (h : ∀ i ∈ fv s, σ i = τ i) :
    act σ s = act τ s := by
  induction s with
  | hole i => exact h i (by simp [fv])
  | atom => rfl
  | app a b l r =>
    simp only [act]
    rw [l (fun i m => h i (List.mem_append.mpr (Or.inl m))),
        r (fun i m => h i (List.mem_append.mpr (Or.inr m)))]

theorem slotAgreement (σ τ : Sub) (tag : Nat) (params : List Nat) (slot : Shape)
    (inside : ∀ i ∈ fv slot, i ∈ params)
    (eq : act σ (nominal tag (params.map hole)) =
          act τ (nominal tag (params.map hole))) : act σ slot = act τ slot := by
  simp only [nominal,act,spineMap,Shape.app.injEq,spineInj,
    List.map_map,true_and] at eq
  apply agreesOn
  intro i h
  exact List.map_inj_left.mp eq i (inside i h)

-- Compile one resolved numeric class at a time. Do not invent an
-- equation for an unoccupied parameter. Keep the residual constraints.
structure Group where
  index : Nat
  facts : Slots.Facts
  target : Option Spine.T
def numeric (n : Spine.T) := atom (100 + n.val)
def emit (g : Group) : Option Equations :=
  match Slots.select g.facts g.target with
  | .pending => some []
  | .reject => none
  | .atType t => some [(hole g.index,numeric t)]
def compile : List Group → Option Equations
  | [] => some []
  | g::gs => do return (← emit g) ++ (← compile gs)

def agrees (ρ : Sub) (g : Group) : Prop :=
  match Slots.select g.facts g.target with
  | .pending => True
  | .reject => False
  | .atType t => ρ g.index = numeric t

theorem numericFixed (ρ : Sub) (t) : act ρ (numeric t) = numeric t := rfl
theorem linear (ρ : Sub) (gs : List Group) (es : Equations) :
    (∃ xs, compile gs = some xs ∧ solves ρ (xs ++ es)) ↔
      (∀ g ∈ gs, agrees ρ g) ∧ solves ρ es := by
  induction gs with
  | nil => simp [compile]
  | cons g gs ih =>
    cases h : Slots.select g.facts g.target <;>
      cases k : compile gs <;>
      simp [compile,emit,h,k,solves,act,numericFixed] at ih ⊢ <;>
      simp only [agrees,h,numeric] at * <;> grind

structure Job where
  groups : List Group
  equations : Equations
  needs : Goals
  face : Shape
def publish (j : Job) : Option (Shape × Goals) := do
  let xs ← compile j.groups
  match solve (xs ++ j.equations) with
  | .impossible _ => none
  | .ok σ _ _ => some (act σ j.face,send σ j.needs)
def admitted (j : Job) (C : Theory) (t : Shape) :=
  ∃ ρ, (∀ g ∈ j.groups, agrees ρ g) ∧ solves ρ j.equations ∧
    honors C ρ j.needs ∧ act ρ j.face = t

theorem principal (j : Job) (C : Theory) (t : Shape) :
    admitted j C t ↔ ∃ s, publish j = some s ∧ realizes C s t := by
  have a : admitted j C t ↔ ∃ ρ, (∃ xs, compile j.groups = some xs ∧
      solves ρ (xs ++ j.equations)) ∧ honors C ρ j.needs ∧ act ρ j.face = t := by
    simp only [admitted,linear,and_assoc]
  rw [a]; unfold publish
  cases h : compile j.groups with
  | none => simp
  | some xs =>
    simp only [bind,Option.bind_some,Option.some.injEq,exists_eq_left']
    cases solve (xs ++ j.equations) with
    | impossible bad => simp [bad]
    | ok σ good best =>
      simp only [Option.some.injEq,exists_eq_left',realizes,Principal.transport]
      constructor
      · rintro ⟨ρ,v,f,rfl⟩
        have eq : act ρ ∘ σ = ρ := funext (best ρ v)
        exact ⟨ρ,by rwa [eq],by rw [←comp,eq]⟩
      · rintro ⟨δ,v,rfl⟩
        exact ⟨_,specialised good δ,v,comp ..⟩

open Slots.Mode
def one (xs : Slots.Facts) (d : Option Spine.T) : Group := ⟨0,xs,d⟩
def test (gs : List Group) (es : Equations := []) :=
  (publish ⟨gs,es,[],nominal 5 [hole 0,hole 1]⟩).map Prod.fst
#guard test [one [(scalar,0),(scalar,1)] none] == some (nominal 5 [numeric 1,hole 1])
#guard test [one [] none] == some (nominal 5 [hole 0,hole 1])
#guard test [one [] (some 2)] == some (nominal 5 [numeric 2,hole 1])
#guard test [one [(rigid,0),(scalar,1)] none] == none
#guard test [one [(scalar,0)] (some 1)] [(hole 0,numeric 0)] == none
#guard test [] [(nominal 5 [hole 0],nominal 6 [hole 0])] == none
#guard test [] [(nominal 5 [hole 0,hole 0],nominal 5 [numeric 0,numeric 1])] == none
end Interfaces
end CallStudy
