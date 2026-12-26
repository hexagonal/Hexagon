import Sums.Recursive.Demand
namespace Polarity
open RecStudy Need
-- true is positive. Each nominal formal has one distinct number.
def key (n : Nat) (p : Bool) := 2*n + (if p then 0 else 1)
inductive Ty where
  | ground
  | var (formal : Nat)
  | pair (x y : Ty)
  | arr (x y : Ty)
  -- One argument of a nominal application. Join all arguments with pair.
  | arg (calleeFormal : Nat) (actual : Ty)

def collect : Ty → Bool → Need
  | .ground, _ => done
  | .var n, p => want (key n p)
  | .pair x y, p => both (collect x p) (collect y p)
  | .arr x y, p => both (collect x (!p)) (collect y p)
  | .arg j x, p => both (gate (key j true) (collect x p))
                           (gate (key j false) (collect x (!p)))

-- An occurrence has a finite witness. A nominal step needs a witness
-- for the callee's formal and one in the caller's actual argument.
inductive Occ (root : Ty) : Ty → Bool → Nat → Prop where
  | atom (n p) : Occ root (.var n) p (key n p)
  | left {x y p k} : Occ root x p k → Occ root (.pair x y) p k
  | right {x y p k} : Occ root y p k → Occ root (.pair x y) p k
  | input {x y p k} : Occ root x (!p) k → Occ root (.arr x y) p k
  | output {x y p k} : Occ root y p k → Occ root (.arr x y) p k
  | keep {x j p k} : Occ root root true (key j true) → Occ root x p k →
      Occ root (.arg j x) p k
  | flip {x j p k} : Occ root root true (key j false) → Occ root x (!p) k →
      Occ root (.arg j x) p k

theorem seen {root t p k} (h : Occ root t p k) (q : Nat → Prop)
    (all : satisfies q (collect root true)) :
    satisfies q (collect t p) → q k := by
  induction h with
  | atom => exact fun a => a
  | left _ ih | input _ ih => exact fun a => ih a.1
  | right _ ih | output _ ih => exact fun a => ih a.2
  | keep _ _ i j => exact fun a => j (a.1 (i all))
  | flip _ _ i j => exact fun a => j (a.2 (i all))

theorem witnessed (root t : Ty) (p : Bool)
    (wrap : ∀ k, Occ root t p k → Occ root root true k) :
    satisfies (Occ root root true) (collect t p) := by
  induction t generalizing p with
  | ground => trivial
  | var n => exact wrap _ (.atom n p)
  | pair _ _ i j =>
      exact ⟨i _ (fun k h => wrap k (.left h)),j _ (fun k h => wrap k (.right h))⟩
  | arr _ _ i j =>
      exact ⟨i _ (fun k h => wrap k (.input h)),j _ (fun k h => wrap k (.output h))⟩
  | arg _ _ i =>
      exact ⟨fun a => i _ (fun k h => wrap k (.keep a h)),
             fun b => i _ (fun k h => wrap k (.flip b h))⟩

theorem principal (root : Ty) (k : Nat) :
    used (collect root true) k ↔ Occ root root true k :=
  ⟨minimal _ _ (witnessed root root true (fun _ h => h)) k,
   fun h => seen h _ (sound _) (sound _)⟩

-- The test for covariance, when the variable is otherwise eligible.
theorem noNegative (root : Ty) (j : Nat) :
    key j false ∉ infer (collect root true) ↔ ¬ Occ root root true (key j false) :=
  not_congr (principal _ _)

theorem injective (n m : Nat) (p q : Bool) :
    key n p = key m q ↔ n = m ∧ p = q := by
  cases p <;> cases q <;> simp [key] <;> omega

open Ty
def signs (t : Ty) := [0,1,2,3].map fun i => decide (i ∈ infer (collect t true))
def a := var 0
def b := var 1
def turn := pair (arr a ground) (pair (arg 0 b) (arg 1 a))
def self := arr (arg 0 a) a
-- A(a) contains B(a). B(b) contains a consumer of b and A(b).
def mutualTypes := pair (arg 1 a) (pair (arr b ground) (arg 0 b))
-- A(a) = Value(a) | Next(A(a -> Int))
def changing := pair a (arg 0 (arr a ground))
#guard signs (pair a (arg 0 a)) == [true,false,false,false]
#guard signs (arg 0 a) == [false,false,false,false]
#guard signs turn == [false,true,false,true]
#guard signs self == [true,true,false,false]
#guard signs mutualTypes == [false,true,false,true]
#guard signs changing == [true,true,false,false]
#guard signs (arr (arr a ground) ground) == [true,false,false,false]
#guard signs (arg 0 (arr a a)) == [false,false,false,false]
-- Formal 0 = Mark's element, formal 1 = Both's parameter.
-- Formal 2 is the local variable in the computed result.
def inspect (x : Ty) := pair (arg 0 a) (pair (arr b b) (arg 1 x))
#guard key 2 false ∉ infer (collect (inspect (arg 0 (var 2))) true)
#guard key 2 false ∈ infer (collect (inspect (var 2)) true)
end Polarity
