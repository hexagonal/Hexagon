import Sums.Derived.Observations
namespace RecStudy
open Nominal Derived
-- An abstract finite tree. Tags are declaration ranks. Lists represent
-- ordered children, including finite sequences of nested values.
variable {A : Type}
def next (x : Answer Ordering) (k : Unit → Answer Ordering) :=
  match x with
  | .ok .eq => k ()
  | other => other

mutual
def walk (r : A → A → Answer Ordering) : Data A → Data A → Answer Ordering
  | .leaf a,.leaf b => r a b
  | .con i xs,.con j ys => next (.ok (compare i j)) (fun _ => walkMany r xs ys)
  | .leaf _,.con _ _ => .ok .lt
  | .con _ _,.leaf _ => .ok .gt
def walkMany (r : A → A → Answer Ordering) :
    List (Data A) → List (Data A) → Answer Ordering
  | [],[] => .ok .eq
  | [],_::_ => .ok .lt
  | _::_,[] => .ok .gt
  | x::xs,y::ys => next (walk r x y) (fun _ => walkMany r xs ys)
end

theorem stop (x : Answer Ordering) (k : Unit → Answer Ordering) (h : x ≠ .ok .eq) :
    next x k = x := by
  cases x with
  | ok o => cases o <;> simp_all [next]
  | _ => rfl
theorem different (i j : Nat) (h : i ≠ j) (xs ys : List (Data A)) (r) :
    walk r (.con i xs) (.con j ys) = .ok (compare i j) := by
  rw [walk,stop]; simp [h]
theorem skipRest (x y : Data A) (xs ys : List (Data A)) (r)
    (h : walk r x y ≠ .ok .eq) :
    walkMany r (x::xs) (y::ys) = walk r x y := by rw [walkMany,stop _ _ h]

theorem tied (x : Answer Ordering) (k : Unit → Answer Ordering) :
    next x k = .ok .eq ↔ x = .ok .eq ∧ k () = .ok .eq := by
  cases x with
  | ok o => cases o <;> simp [next]
  | _ => simp [next]

-- Specialise to exact abstract-value comparison. Domain equivalence
-- may instead be coarser, so this premise is deliberately explicit.
variable (r : A → A → Answer Ordering) (h : ∀ a b, r a b = .ok .eq ↔ a = b)
mutual
theorem walkExact (r : A → A → Answer Ordering) (h : ∀ a b, r a b = .ok .eq ↔ a = b) : ∀ x y, walk r x y = .ok .eq ↔ x = y
  | .leaf a,.leaf b => by simp [walk,h]
  | .con i xs,.con j ys => by simp [walk,tied,walksExact r h xs ys]
  | .leaf _,.con _ _ => by simp [walk]
  | .con _ _,.leaf _ => by simp [walk]
theorem walksExact (r : A → A → Answer Ordering) (h : ∀ a b, r a b = .ok .eq ↔ a = b) : ∀ xs ys, walkMany r xs ys = .ok .eq ↔ xs = ys
  | [],[] => by simp [walkMany]
  | [],_::_ => by simp [walkMany]
  | _::_,[] => by simp [walkMany]
  | x::xs,y::ys => by simp [walkMany,tied,walkExact r h x y,walksExact r h xs ys]
end

-- Same is already defined in the published proof. Compare independently
-- of a domain ordering such as one that forgets decimal scale.
include h in
theorem agreesWithExact [DecidableEq A] (x y : Data A) :
    walk r x y = .ok .eq ↔ Derived.same x y = true := by
  rw [walkExact r h,Derived.exact]

def cmpTest (x y : Nat) : Answer Ordering :=
  if x = 99 then .fault 1 else if x = 100 then .loops else .ok (compare x y)
def deep (n k : Nat) : Data Nat := .con 0 [.con 1 [.leaf n],.leaf k]
#guard walk cmpTest (deep 1 99) (deep 2 99) == .ok .lt
#guard walk cmpTest (deep 1 99) (deep 1 99) == .fault 1
#guard walk cmpTest (deep 1 100) (deep 1 0) == .loops
#guard walk cmpTest (deep 1 100) (.con 2 []) == .ok .lt
end RecStudy
