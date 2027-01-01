import Std

namespace ConstraintStudy
namespace Subjects

-- Normalised static signatures. Encoding a rigid n-ary head as a spine
-- keeps all its argument positions, including phantom parameters.
inductive Form where
  | var (i : Nat)
  | con (k : Nat)
  | app (f x : Form)
  | proj (p : Nat) (x : Form)
  deriving DecidableEq, Repr
inductive Ty where
  | atom (k : Nat)
  | app (f x : Ty)
  deriving DecidableEq, Repr
abbrev Env := Nat → Ty
abbrev Family := Nat → Ty → Ty

def value (p : Family) (e : Env) : Form → Ty
  | .var i => e i
  | .con k => .atom k
  | .app f x => .app (value p e f) (value p e x)
  | .proj k x => p k (value p e x)

def visible (i : Nat) : Form → Bool
  | .var j => i == j
  | .app f x => visible i f || visible i x
  | _ => false

-- For a valid instantiation, read one exposed occurrence from its type.
-- This operation neither checks the rest of the type nor chooses a type.
def recover (i : Nat) : Form → Ty → Option Ty
  | .var j, t => if i = j then some t else none
  | .app f x, .app g y =>
      if visible i f then recover i f g else recover i x y
  | _, _ => none

theorem extract (i : Nat) (h : Form) (p : Family) (e : Env) :
    recover i h (value p e h) = if visible i h then some (e i) else none := by
  induction h with
  | var j => by_cases m : i = j <;> simp [recover,visible,value,m]
  | con => rfl
  | app f x a b =>
    by_cases m : visible i f <;> simp [visible,value,recover,a,b,m]
  | proj => rfl

def determines (i : Nat) (h : Form) :=
  ∀ (p : Family) (e s : Env), value p e h = value p s h → e i = s i

theorem sound (i h) (m : visible i h) : determines i h := by
  intro p e s eq
  have r := congrArg (recover i h) eq
  simpa only [extract,m,ite_true,Option.some.injEq] using r

-- A constant implied type is a legal forward function. Agreement on
-- a hidden occurrence cannot be guaranteed from functionality alone.
def constant : Family := fun _ _ => .atom 0
theorem hidden (i h) (m : visible i h = false) (e s : Env)
    (same : ∀ j, i ≠ j → e j = s j) :
    value constant e h = value constant s h := by
  induction h with
  | var j => simp [visible] at m; exact same j m
  | con => rfl
  | app f x a b =>
    simp [visible] at m
    rw [value,value,a m.1,b m.2]
  | proj => rfl

theorem criterion (i h) : visible i h ↔ determines i h := by
  constructor
  · exact sound i h
  intro ok
  by_cases yes : visible i h
  · exact yes
  let e : Env := fun _ => .atom 0
  let s : Env := fun j => if i = j then .atom 1 else .atom 0
  have bad := ok constant e s (hidden i h (by simpa using yes) e s (by
    intro j ne; simp [e,s,ne]))
  simp [e,s] at bad

def unary (arg result : Form) := Form.app (.app (.con 0) arg) result
def vector := Form.app (.con 1)
def tag := Form.app (.con 2)
def a := Form.var 0
def b := Form.var 1
def text := Form.con 3
def item := Form.proj 0

#guard visible 0 (unary (vector a) text)
#guard visible 0 (unary (unary a b) text)
#guard visible 0 (unary text a)
#guard visible 0 (unary (tag a) text)
#guard !visible 0 (unary (item a) text)
#guard !visible 0 (unary (vector (item a)) text)
#guard visible 0 (unary a (item a))
#guard !visible 1 (unary a (item b))
#guard !visible 0 (unary (item (item a)) text)

-- Concrete collision on a direct projection even with a known family.
def charTy := Ty.atom 4
def textTy := Ty.atom 3
def chars := Ty.app (.atom 1) charTy
def items : Family
  | 0, .atom 3 => charTy
  | 0, .app (.atom 1) x => x
  | k, x => .app (.atom k) x

theorem collision :
    textTy ≠ chars ∧ value items (fun _ => textTy) (unary (item a) text) =
      value items (fun _ => chars) (unary (item a) text) := by decide

-- Reduction must precede inspection.
theorem known (e : Env) : value items e (item (vector a)) = value items e a := rfl
end Subjects
end ConstraintStudy
