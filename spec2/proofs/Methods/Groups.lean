import Methods.Numbers
namespace CallStudy
namespace Groups
open Waiting Timing Spine Closing Numbers

-- Treat receivers that need each other as one. Inside the group, a contribution
-- that needs the group itself is no longer a reason to wait.
def cut (d : Deps) (g : List Nat) : Deps :=
  fun x => if x ∈ g then (d x).filter (fun y => !g.contains y) else d x

-- Nothing that could already be settled is lost.
theorem keeps (d : Deps) (g xs) : close d xs ⊆ close (cut d g) xs :=
  extend d _ xs xs (by simp) fun x _ => by unfold cut; split <;> intro y h <;> simp_all

-- If all the group still needs from outside is available, the group is ready.
theorem ready (h : ∀ x ∈ g, x ∈ xs ∧ ∀ y ∈ d x, y ∈ g ∨ y ∈ close d xs) (x) (m : x ∈ g) :
    x ∈ close (cut d g) xs := by
  refine (Waiting.finished ..).mpr ⟨(h x m).1, fun y e => ?_⟩
  simp [cut, m] at e
  exact keeps d g xs (((h x m).2 y e.1).resolve_left e.2)

-- If something it needs from outside is missing, it still waits.
theorem waits (m : x ∈ g) (e : y ∈ d x) (o : y ∉ g) (h : y ∉ close (cut d g) xs) :
    x ∉ close (cut d g) xs :=
  held (.edge (by simp [cut, m, e, o])) h

-- 0: a, 1: b, each supplied by a method on the other.  2: k, 3: k.add(i), 4: x.
def two : Deps | 0 => [1] | 1 => [0] | 3 => [2] | 4 => [3] | _ => []
#guard close two [0,1] == []                    -- "ask for a type"
#guard close (cut two [0,1]) [0,1] == [0,1]     -- the group settles together
#guard rounds (cut two [0,1]) [2,3,4] 1 == [2]  -- The chain is unaffected

-- A BODY'S REQUEST COUNTS AS WELL AS A SUPPLY. Nat = 0, Rat = 3.
--   let k = 2
--   [1, 2].map(x => (x.show(), k.scale(x)))      with scale(k: Nat, by: Rat)
#guard finishLocal mapNumbers == .fixed 0                          -- before k.scale is read
#guard finishLocal {mapNumbers with requests := num 3} == .fixed 3 -- after
-- Both are accepted afterwards, so the difference is silent.
#guard validate (finishLocal mapNumbers) [] (num 3) == .fixed 0
end Groups
end CallStudy
