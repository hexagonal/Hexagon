import Callbacks.Policy
namespace CallStudy
namespace Closing
open Spine Construction Readers Interactions Chains.Plan

-- Local positions only. No element of Parts stands for a mere numeral.
-- Body outputs have already been collected once, with only a genuine
-- destination (not the type chosen from inputs) available to nested work.
def choose (ps out : Parts) (reads : Reads) (d : Option T) : Option T :=
  match d with
  | some t => localType (ps ++ out) reads (some t)
  | none => if ps = [] then localType out reads none
    else (finish ps none).bind fun t => localType out reads (some t)

theorem anchored (ps out reads t) (h : ps ≠ []) :
    choose ps out reads none = some t ↔
    finish ps none = some t ∧ accepts out t ∧ safe reads t := by
  simp [choose,h,Option.bind_eq_some_iff,direct]
  grind

-- Compare with the old pooling policy on exactly the same contributions.
-- An input witness is compulsory precisely in the second stage.
theorem comparison (ps out reads d t) :
    choose ps out reads d = some t ↔
    localType (ps ++ out) reads d = some t ∧
    (d = none → ps ≠ [] → ∃ p ∈ ps, p.2 = t) := by
  cases d with
  | some u => simp [choose]
  | none =>
    by_cases h : ps = []
    · simp [choose,h]
    · rw [anchored _ _ _ _ h,success,Boundary.supplied,Boundary.supplied,Chains.both]
      simp only [List.mem_append]
      grind

-- In a formerly successful choice, losing it means the result is
-- strictly above every established input. No different success replaces it.
theorem loss (ps out reads t) (h : ps ≠ [])
    (old : localType (ps ++ out) reads none = some t) :
    choose ps out reads none = none ↔ ∀ p ∈ ps, p.2 < t := by
  have ok := (Chains.both ..).mp ((Boundary.supplied ..).mp ((success ..).mp old).1).1
  constructor
  · intro fail p m
    have le : p.2 ≤ t := (ok.1 p m).1
    have ne : p.2 ≠ t := fun eq => by
      have a := (comparison ps out reads none t).mpr ⟨old,fun _ _ => ⟨p,m,eq⟩⟩
      rw [fail] at a
      contradiction
    exact Nat.lt_of_le_of_ne le (fun z => ne (Fin.ext z))
  · intro below
    cases e : choose ps out reads none with
    | none => rfl
    | some u =>
      obtain ⟨a,k⟩ := (comparison ..).mp e
      obtain ⟨p,m,v⟩ := k rfl h
      have eq := Option.some.inj (a.symm.trans old)
      exact False.elim ((Nat.ne_of_lt (below p m)) (congrArg Fin.val (v.trans eq)))

theorem order (ps qs out alt : Parts) (rs ss : Reads) (d)
    (hp : ps.Perm qs) (hw : out.Perm alt) (hr : rs.Perm ss) :
    choose ps out rs d = choose qs alt ss d := by
  have z : ps = [] ↔ qs = [] := by
    have := hp.length_eq
    simp only [← List.length_eq_zero_iff]; omega
  apply Option.ext
  intro t
  rw [comparison,comparison,Readers.permute _ _ _ _ _ (fun _ => (hp.append hw).mem_iff)
    (fun _ => hr.mem_iff)]
  simp only [ne_eq,z,hp.mem_iff]

-- Retain outstanding checks rather than manufacture a concrete default.
inductive Decision where
  | pending (rs : Reads)
  | fixed (t : T)
  | reject
  deriving DecidableEq
def classify (ps out : Parts) (rs : Reads) (d : Option T) : Decision :=
  if ps = [] ∧ out = [] ∧ d = none then .pending rs else
  match choose ps out rs d with
  | none => .reject
  | some t => .fixed t
theorem waits (ps out rs d r) :
    classify ps out rs d = .pending r ↔
    ps = [] ∧ out = [] ∧ d = none ∧ rs = r := by
  unfold classify
  split
  · simp_all
  · split <;> grind
theorem decided (ps out rs d t) :
    classify ps out rs d = .fixed t ↔ choose ps out rs d = some t := by
  unfold classify
  split
  · next h => obtain ⟨rfl,rfl,rfl⟩ := h; simp [choose,localType,finish]
  · split <;> simp_all

def literal (t : T) : Parts := [(false,t)]
def state (t : T) := classify (literal t) (literal 3) [] none
-- Product positions here are independent, not repeated occurrences of one variable.
def tupleSeed := (classify [] [] [] none, state 1)
#guard tupleSeed == (.pending [],.reject)
#guard done (closeCall (stored 1) [] none (raw (literal 3))) == none
#guard done (closeCall (fresh (literal 1)) [] none (raw (literal 3))) == some 3
#guard state 1 == .reject
#guard classify [] (literal 3) [] none == .fixed 3
#guard classify (literal 1) (literal 3) [] (some 3) == .fixed 3
#guard classify [] (literal 1) [1] none == .fixed 1
#guard classify [] (literal 1) [1] (some 3) == .reject
#guard classify [(true,2)] (literal 3) [] (some 3) == .reject
#guard classify [(false,1),(false,3)] (literal 3) [] none == .fixed 3
#guard classify [] [] [1] none == .pending [1]
#guard Requests.infer false (.feedback Policy.intStep) (some 3) [] == some (1,3)
end Closing
end CallStudy
