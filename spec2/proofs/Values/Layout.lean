namespace Layout
inductive Tree (A : Type) where
  | tip
  | node (l : Tree A) (x : A) (r : Tree A)
  deriving Repr, DecidableEq
open Tree
variable {A B S : Type}

def entries : Tree A → List A
  | tip => []
  | node l x r => entries l ++ x :: entries r

def rotate : Tree A → Tree A
  | node l x (node m y r) => node (node l x m) y r
  | t => t

theorem rotation (t : Tree A) : entries (rotate t) = entries t := by
  cases t with
  | tip => rfl
  | node l x r => cases r <;> simp [rotate,entries]

def root : Tree A → Option A
  | tip => none
  | node _ x _ => some x

def leaf (x : A) := node tip x tip
def left := node (leaf 1) 2 (node tip 3 (leaf 4))
def right := rotate left
#guard entries left == [1,2,3,4]
#guard entries right == [1,2,3,4]
#guard root left == some 2
#guard root right == some 3

-- Fold with early return, expected failure, fault and divergence.
-- A trace can be included in S. The terminal payload must be preserved.
inductive Run (S : Type) where
  | next (state : S)
  | stop (state : S)
  | expected (payload : Nat)
  | fault (payload : Nat)
  | diverge
  deriving DecidableEq, Repr
def step (f : S → A → Run S) : Run S → A → Run S
  | .next s, a => f s a
  | r, _ => r
def walk (f : S → A → Run S) : Tree A → Run S → Run S
  | tip, s => s
  | node l x r, s => walk f r (step f (walk f l s) x)

theorem traversal (f : S → A → Run S) (t : Tree A) (s : Run S) :
    walk f t s = (entries t).foldl (step f) s := by
  induction t generalizing s with
  | tip => rfl
  | node l x r hl hr => simp [entries,walk,List.foldl_append,hl,hr]

theorem ordered (f : S → A → Run S) (x y : Tree A)
    (h : entries x = entries y) (s : Run S) : walk f x s = walk f y s := by
  rw [traversal,traversal,h]
def failAt (s : Nat) (a : Nat) : Run Nat :=
  if a == 2 then .fault 2 else if a == 3 then .stop 3 else .next s
#guard walk failAt left (.next 0) == .fault 2
#guard walk failAt right (.next 0) == .fault 2
#guard step failAt (.next 0) 3 == .stop 3

theorem compareAfterRotation [DecidableEq A] (t u : Tree A) :
    decide (entries (rotate t) = entries u) = decide (entries t = entries u) := by
  simp [rotation]
end Layout
