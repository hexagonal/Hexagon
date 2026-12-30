import Calls.Completion
import Foundations.Unifier
namespace CallStudy
namespace Principal
open Closure Optimum Completion Visible Shape

-- Types remaining polymorphic after graph decisions use unary evidence.
-- Require only the implication needed for the three surface examples.
structure Algebra where
  receivesNat : Shape → Prop
  semiring : Shape → Prop
  summable : Shape → Prop
  faithful : ∀ a, receivesNat a → semiring a
  addition : ∀ a, semiring a → summable a
inductive Demand where
  | chooseNat | pickNat | addNat | numeral | plus | other (name : Nat)
def needs (A : Algebra) (extra : Nat → Shape → Prop) (t : Shape) : Demand → Prop
  | .chooseNat | .pickNat => A.receivesNat t
  | .addNat => A.receivesNat t ∧ A.summable t
  | .numeral => A.semiring t
  | .plus => A.summable t
  | .other i => extra i t
theorem three (A : Algebra) (e : Nat → Shape → Prop) (t : Shape) :
    needs A e t .chooseNat = needs A e t .pickNat ∧
    needs A e t .pickNat = needs A e t .addNat := by
  refine ⟨rfl,propext ⟨fun h => ⟨h,A.addition _ (A.faithful _ h)⟩,And.left⟩⟩
theorem distinct : ∃ A : Algebra, ∃ t, A.semiring t ∧ ¬A.receivesNat t :=
  ⟨⟨fun _ => False,fun _ => True,fun _ => True,by simp,by simp⟩,atom 4,trivial,id⟩

-- Equations and demands can mention the same type variable arbitrarily often.
abbrev Goals := List (Shape × Demand)
abbrev Theory := Shape → Demand → Prop
def honors (C : Theory) (σ : Sub) (gs : Goals) := ∀ g ∈ gs, C (act σ g.1) g.2
def send (σ : Sub) (gs : Goals) : Goals := gs.map fun g => (act σ g.1,g.2)
theorem transport (C : Theory) (δ σ : Sub) (gs : Goals) :
    honors C δ (send σ gs) ↔ honors C (act δ ∘ σ) gs := by
  simp [honors,send,comp]; grind
theorem specialised {σ : Sub} {es : Equations} (good : solves σ es) (δ : Sub) :
    solves (act δ ∘ σ) es := by
  induction es with
  | nil => trivial
  | cons e es ih =>
    cases e
    simp only [solves,comp] at *
    exact ⟨congrArg _ good.1,ih good.2⟩

variable {n : Nat}
structure Body (n : Nat) where
  graph : Problem n
  storage : Fin n → Bool
  equations : Env (Fin n) → Equations
  demands : Env (Fin n) → Goals
  face : Env (Fin n) → Shape

variable (b : Body n)
def publish : Option (Shape × Goals) :=
  if finish b.graph b.storage then
    let x := best b.graph
    match solve (b.equations x) with
    | .impossible _ => none
    | .ok σ _ _ => some (act σ (b.face x),send σ (b.demands x))
  else none
def allowed (C : Theory) (t : Shape) :=
  ∃ x σ, decided b.graph b.storage x ∧ solves σ (b.equations x) ∧
    honors C σ (b.demands x) ∧ act σ (b.face x) = t
def realizes (C : Theory) (s : Shape × Goals) (t : Shape) :=
  ∃ δ, honors C δ s.2 ∧ act δ s.1 = t

-- A residual qualification can be empty of instances. This is about the
-- exact set of instances, before eligibility and ambiguity checks.
theorem principal (h : bounded b.graph) (C : Theory) (t : Shape) :
    allowed b C t ↔ ∃ s, publish b = some s ∧ realizes C s t := by
  unfold publish
  by_cases a : finish b.graph b.storage = true
  · rw [ite_eq_left a]
    have d := delivers b.graph b.storage h a
    have e : ∀ x, decided b.graph b.storage x ↔ x = best b.graph :=
      fun _ => ⟨fun m => only _ _ m d,fun eq => eq.symm ▸ d⟩
    simp only [allowed,e,exists_and_left]
    cases solve (b.equations (best b.graph)) with
    | impossible bad =>
      simp only [reduceCtorEq,false_and,exists_false,iff_false]
      grind
    | ok σ good most =>
      simp only [Option.some.injEq,exists_eq_left',realizes,Principal.transport]
      constructor
      · rintro ⟨_,rfl,ρ,v,g,rfl⟩
        have f : act ρ ∘ σ = ρ := funext (most ρ v)
        exact ⟨ρ,by rwa [f],by rw [← comp,f]⟩
      · rintro ⟨δ,u,rfl⟩
        exact ⟨_,rfl,_,specialised good δ,u,comp _ _ _⟩
  · rw [ite_eq_right a]
    have no := mt (exactDecision _ _ h).mpr a
    simp [allowed,show ∀ x, ¬ decided b.graph b.storage x from not_exists.mp no]
end Principal
end CallStudy
