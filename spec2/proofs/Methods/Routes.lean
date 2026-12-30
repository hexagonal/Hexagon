import Matching.Lookup.Solver
import Matching.Lookup.Prefix
namespace CallStudy
namespace Routes
open Visible Shape Schedule Solver Authority

-- Stable declarations, before instance selection. Each list is for one spelling.
inductive Op
  | field (id : Nat)
  | companion (id : Nat)
  | member (id : Nat)
  deriving DecidableEq, Repr

def choose : List Op → Option Op
  | [] => none
  | h::rest => if ∀ k ∈ rest, k = h then some h else none

theorem unique (xs : List Op) (op : Op) :
    choose xs = some op ↔ op ∈ xs ∧ ∀ q ∈ xs, q = op := by
  cases xs with
  | nil => simp [choose]
  | cons h rest =>
    simp only [choose,List.mem_cons]
    split <;> simp <;> grind

theorem visibleSet (xs ys : List Op) (p : ∀ k, k ∈ xs ↔ k ∈ ys) :
    choose xs = choose ys := by
  apply Option.ext
  intro a
  simp only [unique,p]

theorem collision (xs : List Op) (hp : p ∈ xs) (hq : q ∈ xs) (d : p ≠ q) :
    choose xs = none := by
  cases h : choose xs with
  | none => rfl
  | some a =>
    have b := (unique xs a).mp h
    exact False.elim (d ((b.2 p hp).trans (b.2 q hq).symm))

structure Site where
  receiver : Shape
  claims : Nat → List Op
  signature : Nat → Op → Equations

def task (x : Site) : Lookup.Task :=
  ⟨x.receiver, fun n => (choose (x.claims n)).map (x.signature n)⟩

def route (s : Sub) (x : Site) :=
  (Lookup.head (act s x.receiver)).bind fun n => choose (x.claims n)

theorem fixedRoute (f : factors s t) (x : Site) (h : route s x = some op) :
    route t x = some op := by
  unfold route at *
  cases e : Lookup.head (act s x.receiver) with
  | none => simp [e] at h
  | some n => rw [readOnce f _ e]; rwa [e] at h

theorem routeOrder (e : ps.Perm qs) (p : js.Perm ks)
    (a : BestEarly ps js s) (b : BestEarly qs ks t) (x : Site) :
    route s x = route t x := by
  apply Option.ext
  intro op
  exact ⟨fixedRoute (order e p a b).1 x, fixedRoute (order e p a b).2 x⟩

theorem checked (x : Site) (s : Sub) :
    Lookup.met false s (task x) ↔
      ∃ n op, Lookup.head (act s x.receiver) = some n ∧
        choose (x.claims n) = some op ∧ solves s (x.signature n op) := by
  simp only [Lookup.met,Lookup.readAt,task]
  cases e : Lookup.head (act s x.receiver) with
  | none => simp
  | some n =>
    cases u : choose (x.claims n) <;> simp [u]

-- The visible wrapper alone suffices even when the edge is residual.
-- No obligation is discharged for the leaf by reading this operation.
theorem wrapperRoute (x : Site) (s : Sub) (w : Strict.wraps (atom h))
    (fit : Prefix.Fit d b (act s x.receiver) (app (atom h) y)) :
    route s x = choose (x.claims h) := by
  obtain ⟨z,e,_⟩ := (Prefix.one w).mp fit
  simp [route,e,Lookup.head]

end Routes
end CallStudy
