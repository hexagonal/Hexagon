import Callbacks.Slots
namespace CallStudy
namespace Destinations
open Slots Slots.Answer Slots.Mode
open Spine (T body)
-- After matching the nominal head and the shape of each declared slot,
-- follow one class of equal type variables. A fixed slot is checked apart.
inductive Expr where
  | value (mode : Mode) (t : T)
  | absent
  | fork (l r : Expr)     -- alternatives, or two slots sharing a variable
  | build (storage : Mode) (payload : Expr)
  | link (payload : Expr)  -- independently solved open link, e.g. id
  | completed (storage : Mode) (e : Expr)
  | callback (storage : Mode) (b : Spine.Body)
open Expr

-- Built values may have a stored view or require equality. Do not
-- manufacture a type for an unoccupied variable.
def storedFact (m : Mode) : Answer → Option Facts
  | pending => some []
  | reject => none
  | atType t => some [(m,t)]

inductive Rule where
  | ordinary | expectedOnly | joint

def gather (rule : Rule) : Expr → Option T → Option Facts
  | value m t,_ => some [(m,t)]
  | absent,_ => some []
  | fork l r,d => do return (← gather rule l d) ++ (← gather rule r d)
  | build m x,d =>
    match rule,d with
    | .joint,_ | .expectedOnly,some _ => gather rule x d
    | _,_ => do storedFact m (select (← gather rule x none) none)
  | link x,d => gather rule x d
  | completed m x,_ => do storedFact m (select (← gather rule x none) none)
  | callback m b,d => (body b d).map (fun t => [(m,t)])
def run (rule : Rule) (e : Expr) (d : Option T) : Answer :=
  match gather rule e d with
  | none => reject
  | some ps => select ps d

-- Structural equalities are preconditions: unknown names, incompatible
-- heads or unsolved lookup cannot use this calculation to choose a case.
theorem distribute (m x y d) :
    run .joint (build m (fork x y)) d =
    run .joint (fork (build m x) (build m y)) d := by
  simp only [run,gather]
theorem reverse (rule x y d) :
    run rule (fork x y) d = run rule (fork y x) d := by
  simp only [run,gather]
  cases gather rule x d <;> cases gather rule y d <;> simp
  apply Slots.order
  simp [or_comm]
theorem regroup (rule x y z d) :
    gather rule (fork x (fork y z)) d = gather rule (fork (fork x y) z) d := by
  simp only [gather]
  cases gather rule x d <;> cases gather rule y d <;> cases gather rule z d <;> simp

-- A depth-independent test of signature links and direct constructors.
def nest : Nat → Expr → Expr
  | 0,x => x
  | n+1,x => link (build rigid (nest n x))
theorem depth (n x d) : gather .joint (nest n x) d = gather .joint x d := by
  induction n <;> simp_all [nest,gather]
theorem sealed (m x r d t u) (h : run r x none = atType t) :
    run r (completed m x) d = atType u ↔
    select [(m,t)] d = atType u := by
  unfold run at *
  cases g : gather r x none <;> simp [gather,g] at *
  simp [h,storedFact]
theorem noRebuild (x r d t u) (h : run r x none = atType t)
    (k : run r (completed rigid x) d = atType u) : u = t :=
  (lock _ _ _ _ (List.mem_singleton_self _) ((sealed rigid x r d t u h).mp k)).symm

def box (x : T) := build rigid (value scalar x)
def opt (x : T) := build view (value scalar x)
theorem splits : ∀ x y : T,
    (run .expectedOnly (fork (box x) (box y)) none ≠
     run .joint (fork (box x) (box y)) none ↔ x ≠ y) := by decide
theorem written : ∀ x t : T,
    run .expectedOnly (box x) (some t) = run .joint (box x) (some t) ∧
    (run .joint (box x) (some t) = atType t ↔ x ≤ t) ∧
    (run .ordinary (box x) (some t) = atType t ↔ x = t) := by decide
theorem someDifference : ∀ x y : T,
    (run .expectedOnly (fork (opt x) (opt y)) none ≠
     run .joint (fork (opt x) (opt y)) none ↔
     (x = 2 ∧ y = 3) ∨ (x = 3 ∧ y = 2)) := by decide

def checked (e : Expr) (t : T) := run .joint e (some t)
def infer (e : Expr) := run .joint e none
#guard checked (box 0) 1 == atType 1
#guard infer (fork (box 0) (box 1)) == atType 1
#guard infer (fork (completed rigid (box 0)) (box 1)) == reject
#guard infer (fork (box 0) (completed rigid (box 1))) == atType 1
#guard checked (link (box 0)) 1 == atType 1
#guard checked (build rigid (box 0)) 1 == atType 1
#guard checked (build rigid (value rigid 0)) 1 == reject
#guard checked (build rigid (value view 2)) 3 == reject
#guard checked (build rigid (value scalar 2)) 3 == atType 3
#guard infer (build rigid (fork (value scalar 0) (value scalar 1))) == atType 1
#guard infer (fork (build rigid absent) (box 2)) == atType 2
#guard infer (build rigid absent) == pending
#guard infer (fork (build rigid (value view 2)) (box 3)) == reject
#guard infer (fork (opt 2) (opt 3)) == atType 3
#guard infer (fork (completed view (opt 2)) (opt 3)) == reject
#guard checked (completed view (opt 0)) 1 == atType 1
-- A peer is not a destination for a nested callback. The output is
-- checked as a scalar after a checksum, or as a stored vector after map.
def sumCase := build view (callback scalar Policy.intStep)
def priceCase := build rigid (callback view ⟨2,[]⟩)
#guard infer (fork sumCase (opt 3)) == atType 3
#guard checked sumCase 3 == reject
#guard checked (completed view sumCase) 3 == atType 3
#guard infer (fork priceCase (build rigid (value view 3))) == reject
#guard checked priceCase 3 == atType 3
end Destinations
end CallStudy
