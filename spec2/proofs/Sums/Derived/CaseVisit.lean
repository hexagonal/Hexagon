import Sums.Derived.Case
import Sums.Derived.Observations
namespace Reply
open Nominal
-- The visit to the tag is labelled 0. Slot calls are numbered from 1.
def seeTag (s : Trace A) : Trace A := (0 :: s.1,s.2)

-- Adding a tag visit in front of the actual union implementation has
-- the same traversal and outcome as a single product scan.
theorem eqFirst (i j : Nat) (xs : Calls Bool) :
    seeTag (tagged i j false (fun _ => eqScan xs)) =
      eqScan ((0,.ok (i == j))::xs) := by
  by_cases h : i = j
  · subst j; simp [seeTag,tagged,eqScan,scan]
  · have ne : (i == j) = false := by simpa using h
    simp [seeTag,tagged,eqScan,scan,h,ne]

theorem ordFirst (i j : Nat) (xs : Calls Ordering) :
    seeTag (tagged i j (compare i j) (fun _ => ordScan xs)) =
      ordScan ((0,.ok (compare i j))::xs) := by
  by_cases h : i = j
  · subst j; simp [seeTag,tagged,ordScan,scan]
  · have ne : (compare i j == Ordering.eq) = false := by simpa using h
    simp [seeTag,tagged,ordScan,scan,h,ne]

-- A mismatched tag admits no generic operation on the two unrelated
-- payload types. The product scan is independent of any synthetic tail.
theorem arbitraryTail (i j : Nat) (h : i ≠ j) (xs ys : Calls Ordering) :
    ordScan ((0,.ok (compare i j))::xs) =
      ordScan ((0,.ok (compare i j))::ys) := by
  rw [← ordFirst,← ordFirst]; simp [tagged,h]

-- Equality of return values follows for *any* matching total comparison,
-- but is not evidence that a handwritten implementation was derived.
theorem allOrders (l : Law A) (f : A → A → Bool) :
    (∀ x y, f x y = true ↔ l.cmp x y = .eq) ↔ f = l.equal :=
  CaseFirst.onlyOne l f

theorem reverseExists (l : Law A) (x y : A) (h : l.cmp x y = .lt) :
    ∃ r : Law A, r.equal = l.equal ∧ r.cmp x y = .gt := by
  refine ⟨CaseFirst.reversed l,rfl,?_⟩
  change l.cmp y x = .gt
  rw [l.flip x y,h]; rfl

-- Structural ordering and domain equality can have distinct evaluation
-- behaviour even when all successful comparisons are logically consistent.
def compatible (x : Answer Bool) (y : Answer Ordering) : Prop :=
  ∀ b c, x = .ok b → y = .ok c → (b = true ↔ c = .eq)
theorem normalOnly : compatible (.fault 1) (.ok .eq) ∧
    (.fault 1 : Answer Bool) ≠ .ok true := by
  simp [compatible]

#guard ordScan [(0,.ok .gt),(1,.loops)] == ([0],.ok .gt)
#guard eqScan [(0,.ok true),(1,.fault 2)] == ([0,1],.fault 2)
end Reply
