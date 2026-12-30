import Callbacks.Spine
namespace CallStudy
namespace Signals
open Spine Spine.Plan Spine.Expr Visible Visible.Shape

-- A consumer can check two already settled values separately iff
-- their independently completed least result also fits. This lets us
-- account for completed subcalls without revisiting their arguments.
theorem compatible : ∀ (s : Bool) (a b t : T),
    ((joinAt s a b).bind fun z => check s z t) =
    (do let x ← check s a t; let y ← check s b t; joinAt s x y) := by decide

theorem joint (s p q d) : useAt s (both s p q) d = combine s p q d := by
  cases p with
  | wait => rfl
  | ready x =>
    cases q with
    | wait => rfl
    | ready y =>
      cases d with
      | none => rfl
      | some t =>
        cases x <;> cases y <;> simp [both,combine,useAt,compatible]

-- A declarative account of which type can be delivered at a use.
def atUse (s : Bool) (x : T) (d : Option T) (u : T) :=
  match d with
  | none => x = u
  | some t => fits s x t ∧ t = u
def admits (s : Bool) : Expr → Option T → T → Prop
  | .done x,d,u => atUse s x d u
  | .unfinished b,d,u => u = d.getD b.source ∧ fits false b.source u ∧
      ∀ r ∈ b.reads, fits false u r
  | .linked x,d,u => admits s x d u
  | .deferred x,d,u | .completed x,d,u => ∃ v, admits s x none v ∧ atUse s v d u
  | .fixed t x,d,u => ∃ v, admits s x (some t) v ∧ atUse s v d u
  | .merge x y,d,u => ∃ a b, admits s x d a ∧ admits s y d b ∧ Spine.least s a b u

theorem closedUse (s r d u) :
    useAt s (ready r) d = some u ↔ ∃ x, r = some x ∧ atUse s x d u := by
  cases d <;> simp [useAt,Option.bind_eq_some_iff,checkOk,atUse]

theorem exact (s e d u) : run s e d = some u ↔ admits s e d u := by
  unfold run
  induction e generalizing d u with
  | done x => simp [plan,closedUse,admits]
  | unfinished b =>
    simp only [plan,useAt,body,admits]
    split
    · next h => exact ⟨fun e => by cases e; exact ⟨rfl,h⟩,fun k => by rw [k.1]⟩
    · next h =>
        constructor
        · intro e; contradiction
        · rintro ⟨rfl,q⟩; contradiction
  | linked x ih => simp only [plan,samePlan,ih,admits]
  | completed x ih => simp only [plan,completeAt,closedUse,ih,admits]
  | deferred x ih => simp only [plan,finished,completeAt,closedUse,ih,admits]
  | fixed t x ih => simp only [plan,require,closedUse,ih,admits]
  | merge x y ih ik =>
    simp only [plan,joint,combine,bind,Option.bind_eq_some_iff,ih,ik,joinOk,admits]
    constructor
    · rintro ⟨x,h,y,q,w⟩
      exact ⟨x,y,h,q,w⟩
    · rintro ⟨x,y,h,q,w⟩
      exact ⟨x,h,y,q,w⟩

theorem unique {s e d t u} (a : admits s e d t) (b : admits s e d u) : t = u :=
  Option.some.inj (((exact ..).mpr a).symm.trans ((exact ..).mpr b))

-- Unify the receiving signature and any already known callback.
-- The application slot and result are leaves in the solved signature.
def link (es : Equations) (a b : Shape) : Option Bool :=
  match solve es with
  | .impossible _ => none
  | .ok σ _ _ => some (act σ a == act σ b)
def necessary (es : Equations) (a b : Shape) :=
  (∃ σ, solves σ es) ∧ ∀ σ, solves σ es → act σ a = act σ b
theorem criterion (es a b) : link es a b = some true ↔ necessary es a b := by
  unfold link necessary
  cases solve es with
  | impossible h => simp [h]
  | ok σ h k =>
    simp only [Option.some.injEq,beq_iff_eq]
    constructor
    · intro eq
      refine ⟨⟨σ,h⟩,fun ρ good => ?_⟩
      have f : act ρ ∘ σ = ρ := funext (k ρ good)
      rw [← f,comp,comp,eq]
    · exact fun p => p.2 σ h

-- A fixed output may be unrelated to the argument. The deferred
-- constructor here only represents a body that forwards its argument.
def arrow (a b : Shape) := app (app (atom 8) a) b
def a := hole 0
def b := hole 1
def c := hole 2
def applyId := [(arrow a b,arrow c c)]
def applyFresh := [(arrow a b,arrow (hole 3) (hole 4))]
#guard link applyId a b == some true
#guard link applyFresh a b == some false
#guard link [(a,c),(c,b)] a b == some true
#guard link [(a,app (atom 7) a)] a b == none
#guard link [(arrow a b,arrow (atom 0) (atom 1))] a b == some false
end Signals
end CallStudy
