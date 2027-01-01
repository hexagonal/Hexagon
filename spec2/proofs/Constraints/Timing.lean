import Constraints.Floors
namespace ConstraintStudy
namespace Timing
open CallStudy Inheritance Basis
variable {m : Nat} (p : Public m)

-- A requirement occurrence has an owner and a set of decisions at
-- which it counts. Repeated occurrences may have different visibility.
structure Origin (m : Nat) (I : Type) where
  id : Fin m
  eligible : I → Bool

variable {I : Type}
def visible (i : I) (xs : List (Origin m I)) :=
  (xs.filter (fun x => x.eligible i)).map Origin.id

def select (i : I) (xs : List (Origin m I)) :=
  basis p (visible i xs)

theorem parts (d : Levels p) (i : I) (xs ys : List (Origin m I)) :
    select p i (xs ++ ys) = basis p (select p i xs ++ select p i ys) := by
  simp only [select,visible,List.filter_append,List.map_append,mergeBasis p d]

-- Necessary and sufficient condition for discarding one occurrence
-- while preserving every decision. Includes duplicate names.
theorem discard (d : Levels p) (x : Origin m I) (xs : List (Origin m I)) :
    (∀ i, select p i (x::xs) = select p i xs) ↔
    ∀ i, x.eligible i → has p (visible i xs) x.id := by
  constructor
  · intro h i ok
    have atI := h i
    simp [select,visible,ok] at atI
    have e : same p (x.id :: visible i xs) (visible i xs) := (normal p d ..).mpr atI
    exact (exactHas ..).mpr fun P c a => ((e P c).mpr a) _ List.mem_cons_self
  · intro h i
    cases ok : x.eligible i with
    | false => simp [select,visible,ok]
    | true =>
      have eq := unique p (inlineBase p (visible i xs) x.id ((exactHas ..).mp (h i ok)))
      simpa [select,visible,ok] using eq

-- Use a two-atom hierarchy. An independent signed demand
-- must survive until the method receiver is chosen. Only then can an
-- additional fractional demand depending on that choice be checked.
def independent : Origin 2 Bool := ⟨0,fun _ => true⟩
def dependent : Origin 2 Bool := ⟨1,id⟩
def laterOnly : Origin 2 Bool := ⟨0,id⟩

theorem changes : select Early.two false [independent,dependent] = [0] ∧
    select Early.two true [independent,dependent] = [1] ∧
    select Early.two false [dependent] = [] := by decide

theorem duplicate : select Early.two false [independent,laterOnly] = [0] ∧
    select Early.two false [laterOnly] = [] := by decide

theorem choiceLoss : rank Early.two (select Early.two false [independent,dependent]) = 1 ∧
    rank Early.two (select Early.two false [dependent]) = 0 ∧
    rank Early.two (select Early.two true [independent,dependent]) = 3 := by decide
end Timing
end ConstraintStudy
