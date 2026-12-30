import Sums.Choices
import Std

namespace CallStudy
namespace Delivery
open Ordered
variable {M : Type → Type} [Monad M] {n : Nat} {A B L : Type}
abbrev Input (P : Fin n → Type) := (i : Fin n) → P i
abbrev Jobs (M : Type → Type) (P : Fin n → Type) := (i : Fin n) → M (P i)

def cons {P : Fin (n+1) → Type} (x : P 0) (xs : Input (fun i : Fin n => P i.succ)) :
    Input P := Fin.cases x xs

-- Consume the written arguments in order. Each failure can stop the suffix.
-- The collector is an interpreter, with no commitment to a run-time tuple.
def gather : {n : Nat} → (P : Fin n → Type) → Jobs M P → M (Input P)
  | 0, _, _ => pure (fun i => Fin.elim0 i)
  | n+1, P, jobs => do
      let x ← jobs 0
      let xs ← gather (fun i : Fin n => P i.succ) (fun i => jobs i.succ)
      pure (cons (P:=P) x xs)

variable [LawfulMonad M]
theorem gathered (P : Fin n → Type) (v : Input P) :
    gather (M:=M) P (fun i => pure (v i)) = pure v := by
  induction n with
  | zero =>
    rw [gather]
    exact congrArg pure (funext fun i => Fin.elim0 i)
  | succ n ih =>
    rw [gather,pure_bind,ih _ (fun i => v i.succ),pure_bind]
    apply congrArg pure
    funext i; cases i using Fin.cases <;> rfl

-- A pass that needs just the effects still visits precisely the written jobs.
def visit : {n : Nat} → (P : Fin n → Type) → Jobs M P → M Unit
  | 0, _, _ => pure ()
  | n+1, P, jobs => jobs 0 >>= fun _ =>
      visit (fun i : Fin n => P i.succ) (fun i => jobs i.succ)
theorem visits (P : Fin n → Type) (jobs : Jobs M P) :
    (gather P jobs >>= fun _ => pure ()) = visit P jobs := by
  induction n with
  | zero => simp [gather,visit]
  | succ n ih =>
    rw [gather,visit,bind_assoc]
    apply congrArg (Bind.bind (jobs 0))
    funext x
    simp only [bind_assoc,pure_bind]
    exact ih _ _

variable {P : L → Type}
-- w assigns each written argument its resolved key. d orders those keys
-- at the receiving declaration. L can itself be the set of positions.
def deliver (w d : Order L n) (e : (k : L) → M (P k)) :
    M (Slots d P) := do
  let written ← gather (fun i => P (w.label i)) (fun i => e (w.label i))
  pure (reindex (P:=P) w d written)

theorem placed (w d : Order L n) (v : Fields P) :
    deliver (M:=M) w d (fun k => pure (v k)) = pure (pack d v) := by
  unfold deliver
  rw [gathered (M:=M) (fun i => P (w.label i)) (fun i => v (w.label i)),pure_bind]
  change pure (reindex (P:=P) w d (pack w v)) = _
  simp only [reindex,byName]

theorem regroup (w d d' : Order L n) (e : (k : L) → M (P k)) :
    (deliver w d e >>= fun xs => pure (reindex (P:=P) d d' xs)) = deliver w d' e := by
  simp only [deliver,bind_assoc,pure_bind,Ordered.compose]

theorem schedule (w d : Order L n) (e : (k : L) → M (P k)) :
    (deliver w d e >>= fun _ => pure ()) =
      visit (fun i => P (w.label i)) (fun i => e (w.label i)) := by
  simp only [deliver,bind_assoc,pure_bind,visits]

-- Resolve the target first. Pre-evaluated pipe or receiver slots are
-- inputs to jobs, so they need no repeated evaluation.
def call (w d : Order L n) (callee : M (Slots d P → M B))
    (e : (k : L) → M (P k)) : M B := do
  let f ← callee
  let args ← deliver w d e
  f args

theorem application (w d : Order L n) (f : Slots d P → M B) (v : Fields P) :
    call w d (pure f) (fun k => pure (v k)) = f (pack d v) := by
  unfold call
  rw [pure_bind,placed w d v,pure_bind]
end Delivery
end CallStudy
