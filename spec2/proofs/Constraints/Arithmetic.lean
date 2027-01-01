import Constraints.Obligations
namespace ConstraintStudy
namespace Threshold
open CallStudy Inheritance Obligations Simple Friendly
variable {m n : Nat} (p : Public m)

def separateTest (goal : Face m) :=
  ∀ s t, allOf p (s ++ t) goal = (allOf p s goal || allOf p t goal)

theorem one (goal : Face m) (ne : goal ≠ []) :
    separateTest p goal ↔ ∃ a ∈ goal, same p goal [a] := by
  constructor
  · intro h
    have witness (s : Face m) (hit : allOf p s goal) : ∃ a ∈ s, allOf p [a] goal := by
      induction s with
      | nil =>
        cases goal with
        | nil => contradiction
        | cons a l => simp [allOf,has] at hit
      | cons i s ih =>
        rw [show i::s = [i] ++ s from rfl,h,Bool.or_eq_true] at hit
        rcases hit with a|b
        · exact ⟨i,by simp,a⟩
        · obtain ⟨j,k,r⟩ := ih b
          exact ⟨j,by simp [k],r⟩
    obtain ⟨a,k,r⟩ := witness goal ((entailsAll ..).mpr (fun _ _ h => h))
    refine ⟨a,k,fun P c => ⟨?_,(entailsAll ..).mp r P c⟩⟩
    intro f i hi
    exact (List.mem_singleton.mp hi).symm ▸ f a k
  · rintro ⟨a,_,h⟩ s t
    have f (r : Face m) : allOf p r goal = has p r a := by
      rw [sameAll p (s:=r) (t:=r) (fun _ _ => Iff.rfl) h]
      simp [allOf]
    simp [f,has,List.any_append]

-- The two threshold tests can each require a conjunction. Check each
-- once on the combined requirements at an already established position.
structure Policy (m : Nat) where
  signed : Face m
  frac : Face m

variable (d : Policy m)
def floorAt (s : Face m) : Nat :=
  if allOf p s d.frac then 3 else if allOf p s d.signed then 1 else 0

def meets (s : Face m) (k : Nat) :=
  (allOf p s d.signed → 1 ≤ k) ∧ (allOf p s d.frac → 3 ≤ k)

theorem floorView (s : Face m) (stored : Bool) (k : Nat) :
    view stored (floorAt p d s) k ↔ meets p d s k := by
  unfold view floorAt meets
  split <;> grind

theorem stable {s t : Face m} (h : same p s t) :
    floorAt p d s = floorAt p d t := by
  unfold floorAt
  rw [sameAll p h (a:=d.frac) (b:=d.frac) (fun _ _ => Iff.rfl),
      sameAll p h (a:=d.signed) (b:=d.signed) (fun _ _ => Iff.rfl)]

theorem original (s : Face m) :
    floorAt p ⟨[p.signed],[p.frac]⟩ s = rank p s := by
  simp [floorAt,rank,allOf]

theorem failsMax :
    let d : Policy 2 := ⟨[0],[0,1]⟩
    floorAt separate d [0,1] >
      max (floorAt separate d [0]) (floorAt separate d [1]) := by decide

variable (g : Graph n) (s : Fin n → Face m)
def addFloors : Graph n := {g with low := fun i => floorAt p d (s i) :: g.low i}
def allowed (x : X n) := anchored g x ∧ ∀ i, meets p d (s i) (x i)
theorem compile (x : X n) :
    anchored (addFloors p d g s) x ↔ allowed p d g s x := by
  constructor
  · rintro ⟨⟨cap,l,u,e⟩,pin⟩
    exact ⟨⟨⟨cap,fun i k h => l i k (List.mem_cons_of_mem _ h),u,e⟩,pin⟩,
      fun i => (floorView ..).mp (l i _ List.mem_cons_self)⟩
  · rintro ⟨⟨⟨cap,l,u,e⟩,pin⟩,a⟩
    refine ⟨⟨cap,?_,u,e⟩,pin⟩
    intro i k h
    rcases List.mem_cons.mp h with rfl|b
    · exact (floorView ..).mpr (a i)
    · exact l i k b

def selected (x : X n) := allowed p d g s x ∧
  ∀ y, allowed p d g s y → ∀ i, view g.stored (x i) (y i)
theorem least (x : X n) :
    run (addFloors p d g s) = some x ↔ selected p d g s x := by
  rw [Schemes.result]
  simp only [Schemes.canonical,selected,compile]; rfl

open Visible
theorem principal (eqs : X n → Equations) (needs : X n → Principal.Goals)
    (face : X n → Shape) (C : Principal.Theory) (t : Shape) :
    (∃ x σ, selected p d g s x ∧ solves σ (eqs x) ∧
      Principal.honors C σ (needs x) ∧ act σ (face x) = t) ↔
    ∃ a, Schemes.infer (addFloors p d g s) eqs needs face = some a ∧
      Principal.realizes C a t := by
  rw [← Schemes.principal]
  simp only [Schemes.admits, ← least, ← Schemes.result]
end Threshold
end ConstraintStudy
