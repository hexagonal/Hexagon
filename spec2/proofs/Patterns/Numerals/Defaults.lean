import Patterns.Numerals.Typing
namespace LiteralTyping
open Need Carrier
-- Only invoked for an otherwise undetermined *monomorphic* position
-- with these numeric requirements alone. Ordinary constraints can rule it out.
def defaultFor : Need → Option Carrier
  | whole => some nat
  | negative => some int
  | decimal => some dec
  | fraction => some rat
  | floating => some float
  | _ => none

def rank : Carrier → Nat
  | nat => 0
  | int => 1
  | dec => 2
  | rat => 3
  | float => 4
  | custom .. => 5

theorem first_builtin (b : Bool) (q : Need) {d : Carrier}
    (h : defaultFor q = some d) : accepts b q d ∧
     ∀ c, accepts b q c → c ≠ d → rank d < rank c := by
  cases q <;> simp [defaultFor] at h <;> subst d <;> cases b <;>
    constructor <;> first | rfl | (intro c; cases c <;> simp [accepts,rank])

theorem order (b : Bool) (x y : Need) :
    join b x y = join b y x := by
  cases x <;> cases y <;> cases b <;> rfl

theorem grouping (b : Bool) (x y z : Need) :
    join b (join b x y) z = join b x (join b y z) := by
  cases x <;> cases y <;> cases z <;> cases b <;> rfl

theorem invariant (b : Bool) (xs ys : List Need) (h : xs.Perm ys) :
    collect b xs = collect b ys := by
  induction h with
  | nil => rfl
  | cons _ _ ih => exact congrArg (join _ _) ih
  | swap x y rest =>
    simp only [collect,List.foldr_cons]
    rw [←grouping,order b y x,grouping]
  | trans _ _ a d => exact a.trans d

theorem naturals (b : Bool) (n : Nat) :
    defaultFor (collect b (List.replicate (n+1) whole)) = some nat := by
  have h : collect b (List.replicate (n+1) whole) = whole := by
    induction n with
    | zero => rfl
    | succ n ih =>
      rw [List.replicate_succ]
      change join b whole (collect b _) = whole
      rw [ih]
      rfl
  rw [h]
  rfl

theorem later_signed (b : Bool) :
    defaultFor (collect b [whole,negative]) = some int ∧
    defaultFor (collect b [negative,whole]) = some int ∧
    accepts b (collect b [whole]) nat ∧
    ¬ accepts b (collect b [whole,negative]) nat := by
  cases b <;> decide
end LiteralTyping
