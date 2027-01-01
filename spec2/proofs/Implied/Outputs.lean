import Constraints.Evidence
namespace ConstraintStudy
namespace Outputs
open Visible Shape Evidence

-- Examples of associated outputs. A template may use its local slots
-- in any order or omit them. Only well-scoped templates are admitted.
def args : Shape → List Shape
  | app f a => args f ++ [a]
  | _ => []

theorem argsKnown (ρ : Sub) {s : Shape} {h : Nat} (e : head s = some h) :
    args (act ρ s) = (args s).map (act ρ) := by
  induction s with
  | hole => cases e
  | atom => rfl
  | app f a ih => simp [act,args,ih e]

-- Out of range is a fixed error token. Validated instances never use it.
def atArg (xs : List Shape) : Sub := fun i => xs[i]?.getD (atom 999)

theorem instantiate (xs : List Shape) (ρ : Sub) (t : Shape) :
    act (atArg (xs.map (act ρ))) t = act ρ (act (atArg xs) t) := by
  rw [←comp]
  have h : atArg (xs.map (act ρ)) = act ρ ∘ atArg xs := by
    funext i
    simp only [atArg,List.getElem?_map,Function.comp_apply]
    cases xs[i]? <;> rfl
  rw [h]

-- One fixed projection, indexed by the owner head. An evidence check
-- for the owner is required separately, even for a constant output.
abbrev Family := Nat → Option Shape
inductive Outcome where
  | pending (owner : Shape)
  | absent
  | out (t : Shape)
  deriving DecidableEq, Repr
open Outcome

def reduce (db : Family) (s : Shape) : Outcome :=
  match head s with
  | none => pending s
  | some h => match db h with
    | none => absent
    | some t => out (act (atArg (args s)) t)

def later (db : Family) (ρ : Sub) : Outcome → Outcome
  | pending s => reduce db (act ρ s)
  | absent => absent
  | out t => out (act ρ t)

theorem forwardOnly (db : Family) (ρ : Sub) (s : Shape) :
    reduce db (act ρ s) = later db ρ (reduce db s) := by
  cases e : head s with
  | none => simp [reduce,e,later]
  | some h =>
    simp only [reduce,e,(known ρ e).1,argsKnown ρ e]
    cases db h <;> simp [later,instantiate]

-- Ordered by kind, not by any spelling the language must adopt.
-- Vector, String, Map, and a fixed-output unary constructor.
def item : Family
  | 0 => some (hole 0)
  | 1 => some (atom 4)
  | 2 => some (hole 1)
  | 3 => some (atom 4)
  | _ => none

theorem nonInjective : ∃ x y, x ≠ y ∧ reduce item x = out (atom 4) ∧
    reduce item y = out (atom 4) :=
  ⟨atom 1, app (atom 0) (atom 4), by decide, rfl, rfl⟩

theorem mapValue (k v : Shape) :
    reduce item (app (app (atom 2) k) v) = out v := rfl

end Outputs
end ConstraintStudy
