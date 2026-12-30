import Functions.Exponential
namespace CallStudy
namespace Stages
open Strict Strict.Out

-- A heterogeneous chain of unary calls. The expression producing the initial
-- function is included as stage zero. A proper prefix may stop before any call.
variable {E R : Type} {as : List Type}
def Args : List Type → Type
  | [] => Unit
  | a :: rest => a × Args rest

def Chain (E R : Type) : List Type → Type
  | [] => Out E R
  | a :: rest => Out E (a → Chain E R rest)

def output : (as : List Type) → Chain E R as → Args as → Out E R
  | [], m, _ => m
  | _ :: rest, m, x => Strict.seq m fun f => output rest (f x.1) x.2

def pack : (as : List Type) → (Args as → Out E R) → Chain E R as
  | [], f => f ()
  | _ :: rest, f => ok fun a => pack rest (fun xs => f (a,xs))

def ready : (as : List Type) → Chain E R as → Prop
  | [], _ => True
  | a :: rest, m => ∃ f : a → Chain E R rest, m = ok f ∧ ∀ x, ready rest (f x)

theorem output_pack (f : Args as → Out E R) : output as (pack as f) = f := by
  induction as with
  | nil => funext x; change Unit at x; cases x; rfl
  | cons a l ih =>
    funext x
    exact congrFun (ih (fun xs => f (x.1,xs))) x.2
theorem ready_pack (f : Args as → Out E R) : ready as (pack as f) := by
  induction as with
  | nil => exact True.intro
  | cons a l ih => exact ⟨_,rfl,fun x => ih _⟩
theorem pack_output (m : Chain E R as) : pack as (output as m) = m ↔ ready as m := by
  constructor
  · intro h; rw [← h]; exact ready_pack _
  · induction as with
    | nil => exact fun _ => rfl
    | cons a l ih =>
      intro h
      obtain ⟨f,rfl,hf⟩ := h
      exact congrArg (Out.ok (E:=E)) (funext fun x => ih (f x) (hf x))

-- stop discards a returned function. At the last stage, observe the result.
inductive Test : List Type → Type 1 where
  | finish : Test []
  | stop {a : Type} {l} : Test (a :: l)
  | more {a : Type} {l} (x : a) (k : Test l) : Test (a :: l)

def observe : (as : List Type) → Chain E R as → Test as → Out E (Option R)
  | [], m, .finish => Strict.map some m
  | _ :: _, m, .stop => Strict.map (fun _ => none) m
  | _ :: l, m, .more x k => Strict.seq m fun f => observe l (f x) k

theorem complete (m n : Chain E R as) :
    m = n ↔ ∀ p, observe as m p = observe as n p := by
  constructor
  · rintro rfl p; rfl
  · induction as with
    | nil =>
      intro h
      have t := h .finish
      change Out E R at m n
      change @Eq (Out E R) m n
      cases m <;> cases n <;> simp_all [observe,Strict.map,Strict.seq]
    | cons a l ih =>
      intro h
      have t := h .stop
      change Out E (a → Chain E R l) at m n
      change @Eq (Out E (a → Chain E R l)) m n
      change Strict.map (fun _ => (none : Option R)) m = Strict.map (fun _ => (none : Option R)) n at t
      cases m <;> cases n <;> simp [Strict.map,Strict.seq] at t ⊢
      · exact funext fun x => ih _ _ (fun p => h (.more x p))
      · exact t
end Stages
end CallStudy
