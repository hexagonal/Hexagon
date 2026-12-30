import Calls.Order
import Functions.Exponential
namespace CallStudy
namespace Capture
open Ordered Visit Delivery
variable {L R E : Type} {n : Nat} (hole : L → Bool) (P : L → Type)

-- A direct hole is marked on its resolved slot. Labels are internal keys.
abbrev Part (b : Bool) := (k : L) → hole k = b → P k

def take (b : Bool) (v : Fields P) : Part hole P b := fun k _ => v k
def fill (x : Part hole P false) (y : Part hole P true) : Fields P :=
  fun k => if h : hole k = true then y k h else x k (by simp_all)

theorem fixed (x : Part hole P false) (y : Part hole P true) :
    take hole P false (fill hole P x y) = x := by
  funext k h; simp [take,fill,h]
theorem missing (x : Part hole P false) (y : Part hole P true) :
    take hole P true (fill hole P x y) = y := by
  funext k h; simp [take,fill,h]
theorem whole (v : Fields P) :
    fill hole P (take hole P false v) (take hole P true v) = v := by
  funext k; unfold fill; split <;> rfl

-- Every possible selection of typed slots admits this value-level law.
-- Fixed here means that the values have already been obtained.
def abstractAt (d : Order L n) (f : Strict.Arr E (Slots d P) R)
    (x : Part hole P false) : Strict.Arr E (Part hole P true) R :=
  fun y => f (pack d (fill hole P x y))
def supply (d : Order L n) (g : Part hole P false → Strict.Arr E (Part hole P true) R)
    (s : Slots d P) :=
  let v := unpack d s
  g (take hole P false v) (take hole P true v)
theorem supply_abstract (d : Order L n) (f : Strict.Arr E (Slots d P) R) :
    supply hole P d (abstractAt hole P d f) = f := by
  funext s; simp only [supply,abstractAt,whole,bySlot]
theorem abstract_supply (d : Order L n)
    (g : Part hole P false → Strict.Arr E (Part hole P true) R) :
    abstractAt hole P d (supply hole P d g) = g := by
  funext x y; simp only [supply,abstractAt,byName,fixed,missing]

-- In a real capture the fixed positions may still be computations.
variable {M : Type → Type} [Monad M]
def jobs (f : Part hole (fun k => M (P k)) false)
    (y : Part hole P true) (k : L) : M (P k) :=
  if h : hole k = true then pure (y k h) else f k (by simp_all)
def closure (w d : Order L n) (callee : M (Slots d P → M R))
    (f : Part hole (fun k => M (P k)) false) :=
  fun y => call w d callee (jobs hole P f y)
theorem value_case [LawfulMonad M] (w d : Order L n) (f : Slots d P → M R)
    (x : Part hole P false) (y : Part hole P true) :
    closure hole P w d (pure f) (fun k h => pure (x k h)) y =
      f (pack d (fill hole P x y)) := by
  have hj : jobs hole P (M:=M) (fun k h => pure (x k h)) y =
      fun k => pure (fill hole P x y k) := by
    funext k; unfold jobs fill; split <;> rfl
  unfold closure; rw [hj,application w d f (fill hole P x y)]

-- Only the holes must agree in order. Fixed computations stay in the
-- written schedule, including ones interleaved among the holes.
def before (d : Order L n) (i j : L) := d.pos i < d.pos j
theorem increasing (d : Order L n) : (keys d).Pairwise (before d) := by
  rw [keys,List.pairwise_iff_getElem]
  intro i j hi hj lt
  simp only [before,List.getElem_ofFn,d.left]
  exact lt
theorem order_iff (w d : Order L n) :
    ((keys w).filter hole).Pairwise (before d) ↔
      (keys w).filter hole = (keys d).filter hole := by
  have sorted := (increasing d).filter hole
  constructor
  · intro ok
    exact ((order_perm w d).filter hole).eq_of_pairwise
      (fun a b _ _ h k => by unfold before at h k; omega) ok sorted
  · intro e; rw [e]; exact sorted
end Capture
end CallStudy
