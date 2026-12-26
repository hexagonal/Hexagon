import Sums.Routing
namespace Fallback
open Position
variable {A B C D E F W X Y Z : Type}

-- A strict loop updates the groups after each successful callback.
-- A failed run exposes only the state and exit, never the partial groups.
def loop (route : Step W E F X Y) (push : Z → Y → Z) :
    W → Z → List X → W × Exit E F Z
  | w,z,[] => (w,.returned z)
  | w,z,x::xs =>
    match route w x with
    | (v,.returned y) => loop route push v (push z y) xs
    | (v,.raised e) => (v,.raised e)
    | (v,.faulted f) => (v,.faulted f)
    | (v,.diverged) => (v,.diverged)

theorem onePass (route : Step W E F X Y) (push : Z → Y → Z)
    (w : W) (z : Z) (xs : List X) :
    loop route push w z xs = afterwards (List.foldl push z) (walk route w xs) := by
  induction xs generalizing w z with
  | nil => rfl
  | cons x xs ih =>
    generalize h : route w x = step
    obtain ⟨v,r⟩ := step
    cases r <;> simp [loop,walk,h,ih,afterwards,post]
    cases (walk route v xs).2 <;> rfl

-- A Boolean callback keeps the original input in its selected group.
def keep (pred : Step W E F X Bool) : Step W E F X (Sum X X) :=
  fun w x => afterwards (fun b => if b then .inl x else .inr x) (pred w x)

def push2 (z : List A × List B) : Sum A B → List A × List B
  | .inl a => (z.1 ++ [a],z.2)
  | .inr b => (z.1,z.2 ++ [b])

theorem twoStable (xs : List (Sum A B)) (z : List A × List B) :
    xs.foldl push2 z = (z.1 ++ (split xs).1,z.2 ++ (split xs).2) := by
  induction xs generalizing z with
  | nil => simp [split]
  | cons x xs ih => cases x <;> simp [split,push2,ih]

theorem partitionMap (route : Step W E F X (Sum A B)) (w : W) (xs : List X) :
    loop route push2 w ([],[]) xs = routed route w xs := by
  rw [onePass,once]
  have eq : List.foldl (push2 (A:=A) (B:=B)) ([],[]) = split := by
    funext ys
    simp [twoStable]
  rw [eq]

-- Predicate partition is exactly the two stable filters when the predicate
-- is pure and returns. This identity doesn't duplicate an effectful callback.
def tag (p : X → Bool) (x : X) : Sum X X := if p x then .inl x else .inr x

theorem partition (p : X → Bool) (xs : List X) :
    split (xs.map (tag p)) = (xs.filter p,xs.filter (fun x => !(p x))) := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    cases h : p x <;> simp [tag,h,split,ih]

theorem partitionLoop (p : X → Bool) (w : W) (xs : List X) :
    loop (keep (E:=E) (F:=F) (fun s x => (s,.returned (p x)))) push2 w ([],[]) xs =
    (w,.returned (xs.filter p,xs.filter (fun x => !(p x)))) := by
  let route : Step W E F X (Sum X X) := keep (fun s x => (s,.returned (p x)))
  have h : walk route w xs = (w,.returned (xs.map (tag p))) := by
    induction xs with
    | nil => rfl
    | cons x xs ih =>
      have step : route w x = (w,.returned (tag p x)) := rfl
      rw [walk,step]
      simp only [ih,post,List.map_cons]
  rw [partitionMap,once]
  change afterwards split (walk route w xs) = _
  rw [h]
  simp [afterwards,post,partition]

theorem count2 (xs : List (Sum A B)) :
    (split xs).1.length + (split xs).2.length = xs.length := by
  induction xs with
  | nil => rfl
  | cons x xs ih => cases x <;> simp [split] <;> omega

end Fallback
