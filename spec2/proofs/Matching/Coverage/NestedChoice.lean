import Matching.Coverage.Alternatives
import Matching.Execution.Source

/- The first check reuses `Pat`, `pick` and `matchesShape`. -/
namespace Nested
open Check

-- A written pattern with one alternative singled out.
inductive Ctx where
  | here
  | left (c : Ctx)
  | right (c : Ctx)
  | pairL (c : Ctx) (q : Pat)
  | pairR (p : Pat) (c : Ctx)
  | first (c : Ctx) (q : Pat)
  | later (p : Pat) (c : Ctx)

-- The pattern as written, with any piece at the singled-out place.
def fill (x : Pat) : Ctx → Pat
  | .here => x
  | .left c => .left (fill x c)
  | .right c => .right (fill x c)
  | .pairL c q => .pair (fill x c) q
  | .pairR p c => .pair p (fill x c)
  | .first c q => .alt (fill x c) q
  | .later p c => .alt p (fill x c)

-- The same pattern keeping only the singled-out alternative.
def only (x : Pat) : Ctx → Pat
  | .here => x
  | .left c => .left (only x c)
  | .right c => .right (only x c)
  | .pairL c q => .pair (only x c) q
  | .pairR p c => .pair p (only x c)
  | .first c _ => only x c
  | .later _ c => only x c

-- The same pattern keeping only one earlier alternative, for each of them.
def earlier : Ctx → List Pat
  | .here => []
  | .left c => (earlier c).map .left
  | .right c => (earlier c).map .right
  | .pairL c q => (earlier c).map (.pair · q)
  | .pairR p c => (earlier c).map (.pair p ·)
  | .first c _ => earlier c
  | .later p c => p :: earlier c

def Plain (p : Pat) := ∀ z, pick p z ≠ some true
def Clean : Ctx → Prop
  | .here => True
  | .left c | .right c => Clean c
  | .pairL c q | .pairR q c | .first c q | .later q c => Clean c ∧ Plain q

theorem plain_pick {p : Pat} (h : Plain p) (z : Trace) :
    pick p z = if matchesShape p z then some false else none := by
  have e := erase_marks p z
  have n := h z
  cases k : pick p z with
  | none => simp_all
  | some b => cases b <;> simp_all

-- The simple recipe picks out exactly the shapes `usesMark` does.
theorem recipe (x : Pat) (c : Ctx) (ok : Clean c) (z : Trace) :
    pick (fill (.mark x) c) z = some true ↔
      matchesShape (only x c) z ∧ ∀ e ∈ earlier c, matchesShape e z = false := by
  induction c generalizing z with
  | here =>
    have := erase_marks x z
    cases h : pick x z <;> simp_all [fill,only,earlier,pick]
  | left c ih | right c ih =>
    cases z <;> simp [fill,only,earlier,pick,matchesShape]
    exact ih ok _
  | pairL c q ih =>
    cases z with
    | pair u v =>
      have a := ih ok.1 u
      have b := plain_pick ok.2 v
      cases m : matchesShape q v <;> cases k : pick (fill (.mark x) c) u <;>
        simp_all [fill,only,earlier,pick,matchesShape]
    | _ => simp [fill,only,pick,matchesShape]
  | pairR p c ih =>
    cases z with
    | pair u v =>
      have a := ih ok.1 v
      have b := plain_pick ok.2 u
      cases m : matchesShape p u <;> cases k : pick (fill (.mark x) c) v <;>
        simp_all [fill,only,earlier,pick,matchesShape]
    | _ => simp [fill,only,pick,matchesShape]
  | first c q ih =>
    have a := ih ok.1 z
    have b := plain_pick ok.2 z
    cases k : pick (fill (.mark x) c) z with
    | some v => simp_all [fill,only,earlier,pick]
    | none =>
      have : ¬(pick q z = some true) := ok.2 z
      simp_all [fill,only,earlier,pick]
  | later p c ih =>
    have a := ih ok.1 z
    have b := plain_pick ok.2 z
    cases m : matchesShape p z <;> simp_all [fill,only,earlier,pick]

/- Part 2. `((True)a | (True)b, True)` on a pair whose second slot is False.
   View a answers True. View b faults. Is b ever asked? -/
open Ordered
def w : World Nat where
  root := 0
  select i _ := if i == 1 then some 0 else if i == 2 then some 5 else none
  view i _ := if i == 7 then .done 1 else .fault 19
def isTrue : Ordered.Pat Nat := .test fun x => .done (x == 1)
def viaA : Ordered.Pat Nat := .via 7 isTrue
def viaB : Ordered.Pat Nat := .via 8 isTrue
def second : Ordered.Pat Nat := .slot 2 isTrue
def nested : Ordered.Pat Nat := .both (.slot 1 (.alt viaA viaB)) second
def split : Ordered.Pat Nat := .alt (.both (.slot 1 viaA) second) (.both (.slot 1 viaB) second)

theorem reopening_is_visible :
    tryPat w 0 [] nested = .done none ∧ tryPat w 0 [] split = .fault 19 := by decide
end Nested
