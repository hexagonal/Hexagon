import Tuples.Append.Orders
namespace Eligibility
open Visible Shape Authority Authority.Append

-- Reuse the earlier first-order solver. Atoms 1 and 2 are syntax markers,
-- never standalone types. A signed parameter is wrapped in app t marker.
-- Tuple spines end at atom 0 and their right children are never markers.
inductive Sign | pos | neg | inv deriving Repr, DecidableEq
open Sign

def edge : Shape → Sign
  | atom 1 => neg
  | atom 2 => inv
  | _ => pos

def flip : Sign → Sign
  | pos => neg | neg => pos | inv => inv

def down (p : Sign) : Sign → Sign
  | pos => p | neg => flip p | inv => inv

def fn (a b : Shape) := app (app a (atom 1)) (app b (atom 3))
def opt (a : Shape) := app a (atom 4)
def invariant (a : Shape) := app a (atom 2)

def bad (p : Sign) : Shape → List Nat
  | hole i => if p = pos then [] else [i]
  | atom _ => []
  | app a b => bad (down p (edge b)) a ++ bad p b

@[simp] theorem fn_bad (p : Sign) (a b : Shape) :
    bad p (fn a b) = bad (flip p) a ++ bad p b := by simp [bad,fn,edge,down]
@[simp] theorem opt_bad (p : Sign) (a : Shape) : bad p (opt a) = bad p a := by
  simp [bad,opt,edge,down]
@[simp] theorem inv_bad (p : Sign) (a : Shape) : bad p (invariant a) = fv a := by
  suffices h : ∀ t, bad inv t = fv t by simp [bad,invariant,edge,down,h]
  intro t
  induction t with
  | app a b ha hb => cases h : edge b <;> simp [bad,h,down,flip,ha,hb,fv]
  | _ => simp [bad,fv]

@[simp] theorem edge_pack (xs : List Shape) : edge (pack xs) = pos := by
  cases xs <;> rfl

@[simp] theorem pack_bad (p : Sign) (xs : List Shape) :
    bad p (pack xs) = xs.flatMap (bad p) := by
  induction xs with
  | nil => rfl
  | cons a xs ih => simp [pack,bad,down,ih]

-- Test a single candidate k by changing precisely its disallowed occurrences.
-- The replacement is an arbitrary rigid type. No knowledge of a tuple's
-- length or of an instance dictionary is used for the test.
def paint (k : Nat) (p : Sign) : Shape → Shape
  | hole i => if i = k ∧ p ≠ pos then atom 5 else hole i
  | atom n => atom n
  | app a b => app (paint k (down p (edge b)) a) (paint k p b)

theorem paint_iff (k : Nat) (p : Sign) (t : Shape) :
    paint k p t = t ↔ k ∉ bad p t := by
  induction t generalizing p with
  | atom => simp [paint,bad]
  | hole i => cases p <;> by_cases h : i = k <;> simp_all [paint,bad,Ne.symm]
  | app a b ha hb => simp [paint,bad,ha,hb]

theorem untouched (h : k ∉ fv t) (p : Sign) : paint k p t = t := by
  induction t generalizing p with
  | atom => rfl
  | hole i => simp [fv] at h; simp [paint,Ne.symm h]
  | app a b ha hb =>
    simp [fv] at h
    simp [paint,ha h.1,hb h.2]

theorem paint_pack (k : Nat) (p : Sign) (xs : List Shape) :
    paint k p (pack xs) = pack (xs.map (paint k p)) := by
  induction xs with
  | nil => rfl
  | cons a xs ih => simp [pack,paint,down,ih]

-- The minimal typing premise for our encoding. Substitution cannot turn
-- a bare type variable into a constructor's variance marker.
def regular (s : Sub) := ∀ i, edge (s i) = pos

theorem edge_act (ok : regular s) (t : Shape) : edge (act s t) = edge t := by
  cases t with
  | hole i => exact ok i
  | _ => rfl

def cover (s : Sub) (k : Nat) (xs : List Nat) := ∀ i ∈ xs, k ∉ fv (s i)

theorem distribute (ok : regular s) (k : Nat) (p : Sign) (t : Shape)
    (safe : cover s k (bad p t)) :
    act (paint k pos ∘ s) t = paint k p (act s t) := by
  induction t generalizing p with
  | atom => rfl
  | hole i =>
    by_cases h : p = pos
    · subst p; rfl
    · have absent := safe i (by simp [bad,h])
      simp only [act,Function.comp_apply,untouched absent]
  | app a b ha hb =>
    rw [act,act,paint,edge_act ok]
    exact congr (congrArg app (ha _ (fun i m => safe i (List.mem_append_left _ m))))
      (hb _ (fun i m => safe i (List.mem_append_right _ m)))
end Eligibility
