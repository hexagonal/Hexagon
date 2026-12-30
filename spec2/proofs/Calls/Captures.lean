import Functions.Exponential
namespace CallStudy
namespace Holes
open Strict Strict.Out
variable {A B C P E : Type}

-- An already checked binary operation receives two values together.
-- A pair is the storage model for the two slots, not a source conversion.
abbrev Binary (E A B C : Type) := Arr E (A × B) C
def unary (m : Out E (Arr E A B)) : Out E (Arr E A B) :=
  ok fun a => app m (ok a)
def binary (m : Out E (Binary E A B C)) : Out E (Binary E A B C) :=
  ok fun p => app m (ok p)
def fixFirst (m : Out E (Binary E A B C)) (a : Out E A) : Out E (Arr E B C) :=
  ok fun b => Strict.seq m fun f => Strict.seq a fun x => f (x,b)

-- f(_, _) gives one binary callback. A stored callee is enough.
theorem binary_value (f : Binary E A B C) : binary (ok f) = ok f := rfl
-- x => f(x, _) implements currying, even if f always faults on invocation.
theorem stage_by_hole (f : Binary E A B C) :
    (fun x => fixFirst (ok f) (ok x)) = stage f := rfl
-- The callee of the second call is itself a unary capture.
theorem nested (m : Out E (Arr E A (Arr E B C))) :
    unary (unary m) = unary m := rfl
-- g(_)(y) supplies y to the new *outer* lambda made by g(_).
theorem first_slot (g : Arr E A (Arr E B C)) (y : Out E A) :
    app (unary (ok g)) y = Strict.seq y g := rfl
-- x => g(x)(_) performs the same delay as stage after flatten.
theorem deferred (g : Arr E A (Arr E B C)) :
    (fun x => unary (g x)) = stage (flatten g) := rfl
theorem deferred_exact (g : Arr E A (Arr E B C)) :
    (fun x => unary (g x)) = g ↔ total g := stage_flat g

-- All computations before the hole are packaged into pre.
-- The continuation k includes later expressions, formal tests and the body.
def left (pre : Out E P) (arg : Out E A) (k : P → A → Out E C) :=
  Strict.seq pre fun p => Strict.seq arg (k p)
def inputFirst (pre : Out E P) (arg : Out E A) (k : P → A → Out E C) :=
  Strict.seq arg fun a => Strict.seq pre fun p => k p a

theorem order (pre : Out E P) (arg : Out E A) (k : P → A → Out E C) :
    left pre arg k = inputFirst pre arg k ↔
    normal pre ∨ normal arg ∨ Strict.discard pre = Strict.discard arg := by
  cases pre <;> cases arg <;> simp [normal,left,inputFirst,Strict.discard,Strict.map,Strict.seq]

theorem pipe (callee : Out E (Arr E A C)) (arg : Out E A) :
    app callee arg = inputFirst callee arg (fun f x => f x) ↔
    normal callee ∨ normal arg ∨ Strict.discard callee = Strict.discard arg :=
  order callee arg (fun f x => f x)

theorem captured (m : Out E (Binary E A B C)) (a : Out E A) (b : Out E B) :
    app (fixFirst m a) b = inputFirst (both m a) b (fun p y => p.1 (p.2,y)) := by
  cases m <;> cases a <;> cases b <;> rfl
theorem direct (m : Out E (Binary E A B C)) (a : Out E A) (b : Out E B) :
    app m (both a b) = left (both m a) b (fun p y => p.1 (p.2,y)) := by
  cases m <;> cases a <;> cases b <;> rfl
theorem fixed_before_hole (m : Out E (Binary E A B C)) (a : Out E A) (b : Out E B) :
    app m (both a b) = app (fixFirst m a) b ↔
    normal (both m a) ∨ normal b ∨ Strict.discard (both m a) = Strict.discard b := by
  rw [direct,captured,order]

-- A concrete price with two failing parameter views.
def test (id n : Nat) : Out Nat Nat := if n == 0 then fault id else ok n
def price : Binary Nat Nat Nat Nat :=
  fun (x,y) => Strict.seq (test 1 x) fun a =>
    Strict.seq (test 2 y) fun b => ok (a+b)
def copied (x y : Nat) := Strict.seq (test 2 y) fun b => price (x,b)
theorem bad_wrapper :
    price (0,0) = fault 1 ∧ app (fixFirst (ok price) (ok 0)) (ok 0) = fault 1 ∧
    copied 0 0 = fault 2 := by decide
theorem pipe_regression :
    let q : Out Nat (Arr Nat Nat Nat) := fault 1
    let y : Out Nat Nat := fault 2
    app q y = fault 1 ∧ inputFirst q y (fun f x => f x) = fault 2 := by decide
end Holes
end CallStudy
