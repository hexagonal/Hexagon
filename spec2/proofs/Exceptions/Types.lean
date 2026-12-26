import Foundations.Unifier
import Exceptions.Frontier
namespace Types
open Frontier Visible Shape

-- Each declared head selects its own closed payload type. A nominal ID
-- is internal and resolved by scope. No Eq instance for the payload.
abbrev Family := Head → Type
abbrev Packet (D : Family) := (h : Head) × D h

def project {D : Family} (h : Head) (e : Packet D) : Option (D h) :=
  if eq : e.1 = h then some (eq ▸ e.2) else none

theorem atOwner (D : Family) (h : Head) (x : D h) :
    project h (⟨h,x⟩ : Packet D) = some x := by simp [project]

theorem distinct (D : Family) (h k : Head) (x : D h) (d : h ≠ k) :
    project k (⟨h,x⟩ : Packet D) = none := by simp [project,d]

theorem unique (D : Family) (e : Packet D) (h : Head) (x : D h) :
    project h e = some x ↔ e = ⟨h,x⟩ := by
  rcases e with ⟨k,z⟩
  by_cases hk : k = h
  · subst k
    simp [project]
  · rw [distinct _ _ _ _ hk]
    simp [hk]

-- read(x) = match x with Ok(a) => a; Err(Offline) => fallback; Err(_) => fallback
-- slot 0 is subject, 1 is payload, 2 is fallback, 3 is return,
-- slot 4 is Err's payload. Ordinary equal branch types after selection.
def result (a : Shape) := app (atom 17) a
def exn := atom 18
def rows : Equations := [(hole 0,result (hole 1)),(hole 4,exn),
                          (hole 1,hole 3),(hole 2,hole 3)]
def mgu : Sub
  | 0 => result (hole 1)
  | 2 | 3 => hole 1
  | 4 => exn
  | i => hole i

theorem principal :
    solves mgu rows ∧ ∀ s, solves s rows → ∀ i, act s (mgu i) = s i := by
  refine ⟨⟨rfl,rfl,rfl,rfl,trivial⟩,?_⟩
  intro s h i
  simp [rows,solves,act,exn,result] at h
  unfold mgu
  split <;> simp [act,result,exn] <;> grind

-- Once lookup picks any exception declaration, the subject equation
-- for a test of its head cannot depend on which future tags exist.
def testHead (_ : Head) (x : Shape) : Shape × Shape := (x,exn)
theorem rigid (ps : Equations) (h k : Head) (s : Sub) (x : Shape) :
    solves s (testHead h x :: ps) ↔ solves s (testHead k x :: ps) := Iff.rfl

def infer (ps : Equations) :=
  match solve ps with
  | .ok s .. => some (s 3)
  | .impossible _ => none
#guard infer ((hole 0,result (atom 5)) :: rows) == some (atom 5)
#guard infer ((hole 0,result (atom 5)) :: rows.reverse) == some (atom 5)
#guard infer ((hole 4,atom 5) :: rows) == none
#guard infer ((hole 0,exn) :: rows) == none
#guard infer ((hole 2,result (atom 5)) :: rows) == some (result (atom 5))
end Types
