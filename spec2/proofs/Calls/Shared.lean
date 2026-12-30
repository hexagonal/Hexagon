import Foundations.Unifier
import Calls.Diamond
namespace CallStudy
namespace Shared
open Visible Shape Diamond

-- Established exact scalars and ordinary unresolved arguments have
-- different translations. A known arrow or invariant argument is exact.
inductive Evidence where
  | eq (s t : Shape)
  | need (s : Shape) (r : Req)

abbrev Meaning := Shape → Req → Prop
def holds (C : Meaning) (ρ : Sub) : Evidence → Prop
  | .eq s t => act ρ s = act ρ t
  | .need s r => C (act ρ s) r

def equations : List Evidence → Equations
  | [] => []
  | .eq s t :: rest => (s,t) :: equations rest
  | .need .. :: rest => equations rest

abbrev Goals := List (Shape × Req)
def send (σ : Sub) : List Evidence → Goals
  | [] => []
  | .eq .. :: xs => send σ xs
  | .need s r :: xs => (act σ s,r) :: send σ xs

def respects (C : Meaning) (δ : Sub) (gs : Goals) :=
  ∀ p ∈ gs, C (act δ p.1) p.2

theorem factor (C σ δ es) :
    (∀ e ∈ es, holds C (act δ ∘ σ) e) ↔
      solves (act δ ∘ σ) (equations es) ∧ respects C δ (send σ es) := by
  induction es with
  | nil => simp [equations,solves,respects,send]
  | cons e rest ih =>
    rw [List.forall_mem_cons,ih]
    cases e <;> simp [equations,solves,respects,send,holds,comp,and_assoc,and_left_comm]

def publish (es : List Evidence) (face : Shape) : Option (Shape × Goals) :=
  match solve (equations es) with
  | .impossible _ => none
  | .ok σ _ _ => some (act σ face,send σ es)
def admits (C : Meaning) (es : List Evidence) (face ty : Shape) :=
  ∃ ρ, (∀ e ∈ es, holds C ρ e) ∧ act ρ face = ty
def instances (C : Meaning) (es : List Evidence) (face ty : Shape) :=
  ∃ p, publish es face = some p ∧ ∃ δ, respects C δ p.2 ∧ act δ p.1 = ty

theorem soundEq (C ρ es) (h : ∀ e ∈ es, holds C ρ e) : solves ρ (equations es) := by
  induction es with
  | nil => trivial
  | cons e xs ih =>
    rw [List.forall_mem_cons] at h
    cases e with
    | eq => exact ⟨h.1,ih h.2⟩
    | need => exact ih h.2

theorem liftSol (σ δ es) (h : solves σ es) : solves (act δ ∘ σ) es := by
  induction es with
  | nil => trivial
  | cons p ps ih =>
    exact ⟨by rw [comp,comp,h.1],ih h.2⟩

-- The solver uses ordinary first-order unification, then substitution
-- on the residual predicates. Their truth never selects a unifier.
theorem principal (C es face ty) : instances C es face ty ↔ admits C es face ty := by
  unfold instances publish
  cases solve (equations es) with
  | impossible bad =>
    simp only [reduceCtorEq,false_and,admits]
    exact iff_of_false (by simp) (by rintro ⟨ρ,h,_⟩; exact bad ρ (soundEq _ _ _ h))
  | ok σ good best =>
    simp only [Option.some.injEq,exists_eq_left']
    constructor
    · rintro ⟨δ,h,rfl⟩
      exact ⟨_,(factor ..).mpr ⟨liftSol _ _ _ good,h⟩,comp ..⟩
    · rintro ⟨ρ,h,rfl⟩
      have z : act ρ ∘ σ = ρ := funext (best ρ (soundEq _ _ _ h))
      exact ⟨ρ,((factor C σ ρ es).mp (by rw [z]; exact h)).2,by rw [←comp,z]⟩

-- A call uses the actual shared callee type, one preallocated result
-- position, and independently allocated formal positions for each slot.
def spine : List Shape → Shape
  | [] => atom 0
  | a::xs => app a (spine xs)
def arrow (args : List Shape) (r : Shape) := app (app (atom 1) (spine args)) r
def pair (s t : Shape) := app (app (atom 2) s) t
inductive Input where
  | exact (s : Shape)
  | known (x : Ty)
  | numeral

def emit (d : Shape) : Input → Evidence
  | .exact x => .eq x d
  | .known x => .need d (source x)
  | .numeral => .need d (.generic .semi)

structure Call where
  callee : Shape
  args : List (Shape × Input)
  result : Shape

def row (c : Call) := Evidence.eq c.callee (arrow (c.args.map Prod.fst) c.result) ::
  c.args.map (fun a => emit a.1 a.2)
def body (cs : List Call) (extra : List Evidence) := cs.flatMap row ++ extra

theorem order (C cs ds extra face ty) (p : List.Perm cs ds) :
    instances C (body cs extra) face ty ↔ instances C (body ds extra) face ty := by
  rw [principal,principal]
  simp only [admits,body,List.mem_append,List.mem_flatMap,p.mem_iff]

theorem spineAct (ρ xs) : act ρ (spine xs) = spine (xs.map (act ρ)) := by
  induction xs <;> simp_all [spine,act]
theorem spineInj (xs ys) : spine xs = spine ys ↔ xs = ys := by
  induction xs generalizing ys <;> cases ys <;> simp_all [spine]
theorem sameArrow (ρ : Sub) (c d : Call)
    (e : act ρ c.callee = act ρ d.callee)
    (x : act ρ c.callee = act ρ (arrow (c.args.map Prod.fst) c.result))
    (y : act ρ d.callee = act ρ (arrow (d.args.map Prod.fst) d.result)) :
    c.args.map (act ρ ∘ Prod.fst) = d.args.map (act ρ ∘ Prod.fst) ∧
    act ρ c.result = act ρ d.result := by
  rw [x,y] at e
  simpa [arrow,act,spineAct,spineInj] using e
end Shared
end CallStudy
