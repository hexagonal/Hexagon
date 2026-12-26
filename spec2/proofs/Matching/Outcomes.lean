import Foundations.Defaults.Trace
import Fundamental.BuiltinWidening
namespace Outcomes
open Param BuiltinWidening

-- Return conversion on finite observations, including every finite
-- prefix of an infinite computation. No call on a failed path.
def after (f : A → B) (r : Run A) := seqR r (fun x => .ret (f x))

theorem push (r : Run A) (k : A → Run B) (f : B → C) :
    after f (seqR r k) = seqR r (fun a => after f (k a)) := by
  induction r <;> simp_all [after,seqR]

theorem twice (r : Run A) (f : A → B) (g : B → C) :
    after g (after f r) = after (g ∘ f) r := by
  unfold after
  rw [show seqR (seqR r (fun a => .ret (f a))) (fun b => .ret (g b)) =
    seqR r (fun a => after g (.ret (f a))) from push r _ g]
  rfl

def conditional (r : Run Bool) (yes no : Unit → Run A) :=
    seqR r (fun p => if p then yes () else no ())

def booleanCases (r : Run Bool) (yes no : Unit → Run A) :=
    seqR r (fun p => match p with | true => yes () | false => no ())

theorem equivalent (r : Run Bool) (yes no : Unit → Run A) :
    conditional r yes no = booleanCases r yes no := by
  unfold conditional booleanCases
  congr 1
  funext p
  cases p <;> rfl

-- A step can run a pattern and guard, and return the successful
-- bindings with an index. Its internal cache and state are abstracted.
def dispatch (tests : Run (Option I)) (body : I → Run A) (next : Unit → Run A) :=
    seqR tests (fun hit => match hit with | some i => body i | none => next ())

theorem selected (tests : Run (Option I)) (body : I → Run A)
    (next : Unit → Run A) (f : A → B) :
    after f (dispatch tests body next) =
      dispatch tests (fun i => after f (body i)) (fun _ => after f (next ())) := by
  unfold dispatch
  rw [push]
  congr 1
  funext p
  cases p <;> rfl

theorem committed (i : I) (body : I → Run A) (next next' : Unit → Run A) :
    dispatch (.ret (some i)) body next = dispatch (.ret (some i)) body next' := rfl

theorem impossible (x : Run Empty) (k l : Empty → Run A) : seqR x k = seqR x l := by
  induction x with
  | ret a => exact nomatch a
  | emit _ _ ih => simp [seqR,ih]
  | _ => rfl

-- Coherence is about completed scalars. No distributivity of a
-- conversion through a user-defined arithmetic operation is assumed.
theorem pathOnRuns (s t u : K) (f : Value s → Value t) (g : Value t → Value u)
    (h : ∀ x, widen s t x = some (f x)) (j : ∀ y, widen t u y = some (g y))
    (one : Value s → Value u) (k : ∀ x, widen s u x = some (one x))
    (r : Run (Value s)) : after g (after f r) = after one r := by
  have same : g ∘ f = one := funext fun x =>
    Option.some.inj ((path _ _ _ _ _ _ (h x) (j (f x))).symm.trans (k x))
  rw [twice,same]

example : after Int.ofNat (.emit (.write "paid") (.ret 3)) =
    .emit (.write "paid") (.ret (3 : Int)) := rfl
end Outcomes
