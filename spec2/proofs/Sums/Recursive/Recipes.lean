import Sums.Recursive.Demand
namespace RecStudy

-- One worker summary per concrete operation and head in the group.
-- Each callee parameter has a distinct global requirement key.
-- Product/finite container evidence has been resolved to its actual
-- premises. Leaves are the caller's own residual or failure keys.
-- A linked worker is independently checked even if an argument is unused.
mutual
inductive Slot where
  | constant
  | residual (key : Nat)
  | fields (l r : Slot)
  | call (args : Args)
inductive Args where
  | nil
  | cons (formal : Nat) (arg : Slot) (rest : Args)
end

mutual
def provide (p : Nat → Prop) : Slot → Prop
  | .constant => True
  | .residual k => p k
  | .fields a b => provide p a ∧ provide p b
  | .call args => instantiate p args
def instantiate (p : Nat → Prop) : Args → Prop
  | .nil => True
  | .cons k arg rest => (p k → provide p arg) ∧ instantiate p rest
end

mutual
def lower : Slot → Need
  | .constant => .done
  | .residual k => .want k
  | .fields a b => .both (lower a) (lower b)
  | .call args => supply args
def supply : Args → Need
  | .nil => .done
  | .cons k arg rest => .both (.gate k (lower arg)) (supply rest)
end

variable (p : Nat → Prop)
mutual
theorem lowering : ∀ s, satisfies p (lower s) ↔ provide p s
  | .constant => by simp [lower,satisfies,provide]
  | .residual k => by simp [lower,satisfies,provide]
  | .fields a b => by simp [lower,satisfies,provide,lowering a,lowering b]
  | .call args => by simp [lower,provide,supplying args]
theorem supplying : ∀ args, satisfies p (supply args) ↔ instantiate p args
  | .nil => by simp [supply,satisfies,instantiate]
  | .cons k arg rest => by
    simp [supply,satisfies,instantiate,lowering arg,supplying rest]
end

def system : List Slot → Need
  | [] => .done
  | s::ss => .both (lower s) (system ss)

theorem everyEntry (ss : List Slot) :
    satisfies p (system ss) ↔ ∀ s ∈ ss, provide p s := by
  induction ss with
  | nil => simp [system,satisfies]
  | cons s ss ih => simp [system,satisfies,ih,lowering]

theorem leastInterface (ss : List Slot) (i : Nat) :
    used (system ss) i ↔ ∀ q, (∀ s ∈ ss, provide q s) → q i := by
  simp only [exactNeed,everyEntry]

open Slot
-- A local parameter is a leaf relative to its own entry point.
-- For a one-parameter call the key is the callee's parameter.
def one (key : Nat) (s : Slot) := call (.cons key s .nil)
def x := residual 0
def y := residual 1
def phantom : List Slot := [.constant,one 0 x]
def nest : List Slot := [x,one 0 (fields x x)]
def turn : List Slot := [x,call (.cons 0 y (.cons 1 x .nil))]
def duo : List Slot := [one 1 x, fields y (one 0 y)]
def live (ss : List Slot) (k : Nat) : Bool := decide (k ∈ infer (system ss))
#guard !(live phantom 0)
#guard live nest 0
#guard live turn 0 && live turn 1
#guard live duo 0 && live duo 1
-- A function has no equality. Key 2 denotes the unsupported request.
-- Passing it to a phantom parameter and storing it directly differ.
#guard !(live (one 0 (residual 2) :: phantom) 2)
#guard live (one 0 (residual 2) :: nest) 2
-- An impossible case is still part of the interface under policy A.
#guard live [fields constant (residual 2)] 2
end RecStudy
