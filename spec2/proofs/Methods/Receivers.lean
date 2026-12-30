import Methods.Groups
namespace CallStudy
namespace Receivers
open Waiting Numbers Timing Closing

-- Vertices are receiver type positions after ordinary equality, at a
-- single decision boundary. A dependency points towards what is needed.
-- The list gives all permitted intermediate vertices of a path.
def reaches (d : Deps) : List Nat → Nat → Nat → Bool
  | [], x, y => x == y || (d x).contains y
  | z::zs, x, y =>
    reaches d zs x y || (reaches d zs x z && reaches d zs z y)

theorem refl (d xs x) : reaches d xs x x := by
  induction xs <;> simp_all [reaches]

theorem compose (d xs x y z) (m : y ∈ xs)
    (a : reaches d xs x y) (b : reaches d xs y z) : reaches d xs x z := by
  induction xs generalizing x z with
  | nil => simp at m
  | cons k ks ih =>
    simp only [reaches,Bool.or_eq_true,Bool.and_eq_true] at *
    rcases List.mem_cons.mp m with rfl | mem
    · grind
    · have step := fun i j => ih i j mem
      rcases a with a|⟨a,c⟩ <;> rcases b with b|⟨b,e⟩
      · exact .inl (step _ _ a b)
      · exact .inr ⟨step _ _ a b,e⟩
      · exact .inr ⟨a,step _ _ c b⟩
      · exact .inr ⟨a,e⟩

theorem direct (d xs x y) (p : reaches d [] x y) : reaches d xs x y := by
  induction xs with
  | nil => exact p
  | cons k ks ih => simp [reaches,ih]

theorem more (d xs ys x y) (p : xs ⊆ ys) (a : reaches d xs x y) :
    reaches d ys x y := by
  induction xs generalizing x y with
  | nil => exact direct d _ _ _ a
  | cons k ks ih =>
    have r : ks ⊆ ys := fun _ m => p (List.mem_cons_of_mem _ m)
    simp only [reaches,Bool.or_eq_true,Bool.and_eq_true] at a
    exact a.elim (ih _ _ r) (fun b =>
      compose d ys x k y (p List.mem_cons_self) (ih _ _ r b.1) (ih _ _ r b.2))

def group (d : Deps) (xs : List Nat) (x : Nat) :=
  xs.filter (fun y => reaches d xs x y && reaches d xs y x)

theorem member (d xs x y) : y ∈ group d xs x ↔
    y ∈ xs ∧ reaches d xs x y ∧ reaches d xs y x := by simp [group]

theorem self (d xs x) (m : x ∈ xs) : x ∈ group d xs x := by
  simp [member,m,refl]

theorem sameGroup (a : x ∈ xs) (b : y ∈ group d xs x) :
    group d xs x = group d xs y := by
  obtain ⟨c,h,k⟩ := (member ..).mp b
  unfold group
  apply List.filter_congr
  intro z _
  apply Bool.eq_iff_iff.mpr
  simp only [Bool.and_eq_true]
  exact ⟨fun p => ⟨compose d xs _ _ _ a k p.1,compose d xs _ _ _ a p.2 h⟩,
         fun p => ⟨compose d xs _ _ _ c h p.1,compose d xs _ _ _ c p.2 k⟩⟩

theorem groupOrder (d) (p : xs.Perm ys) (x y) :
    y ∈ group d xs x ↔ y ∈ group d ys x := by
  have e (i j) : reaches d xs i j ↔ reaches d ys i j :=
    ⟨more d _ _ _ _ p.subset, more d _ _ _ _ p.symm.subset⟩
  simp only [member,p.mem_iff,e]

-- Removing feedback is insufficient. Collect every member's outside
-- prerequisites. An ineligible member remains a blocking prerequisite.
def needs (d : Deps) (xs : List Nat) (ok : Nat → Bool) : Deps := fun x =>
  let g := group d xs x
  g.filter (fun y => !ok y) ++ (g.flatMap d).filter (fun y => !g.contains y)

theorem conditions (d xs ok x y) :
    y ∈ needs d xs ok x ↔ (y ∈ group d xs x ∧ ok y = false) ∨
      (∃ z ∈ group d xs x, y ∈ d z) ∧ y ∉ group d xs x := by
  simp [needs,List.mem_flatMap]

def doneAt (d xs ok) := close (needs d xs ok) (xs.filter ok)

theorem together (a : x ∈ xs) (b : y ∈ group d xs x)
    (ready : x ∈ doneAt d xs ok) : y ∈ doneAt d xs ok := by
  have q := (finished ..).mp ready
  have h : ok y = true := by
    apply Classical.byContradiction
    intro h
    have miss := (conditions d xs ok x y).mpr (.inl ⟨b,by simpa using h⟩)
    have good := ((finished ..).mp (q.2 _ miss)).1
    simp [h] at good
  apply (finished ..).mpr
  refine ⟨List.mem_filter.mpr ⟨((member ..).mp b).1,h⟩,?_⟩
  simpa only [needs,sameGroup a b] using q.2

theorem outside (m : y ∈ group d xs x) (edge : z ∈ d y) (other : z ∉ group d xs x)
    (missing : z ∉ doneAt d xs ok) : x ∉ doneAt d xs ok :=
  fun r => missing (((finished ..).mp r).2 _ ((conditions ..).mpr
    (.inr ⟨⟨_,m,edge⟩,other⟩)))

theorem permuted (p : xs.Perm ys) (d ok x) :
    x ∈ doneAt d xs ok ↔ x ∈ doneAt d ys ok := by
  have e (i j) : j ∈ needs d xs ok i ↔ j ∈ needs d ys ok i := by
    simp only [conditions,groupOrder d p]
  exact ⟨fun h => extend _ _ _ _ (p.filter ok).subset
            (fun _ _ _ m => (e _ _).mpr m) h,
         fun h => extend _ _ _ _ (p.filter ok).symm.subset
            (fun _ _ _ m => (e _ _).mp m) h⟩
theorem release (m : x ∈ xs) (valid : ∀ y ∈ group d xs x, ok y = true)
    (supplied : ∀ y ∈ group d xs x, ∀ z ∈ d y, z ∉ group d xs x → z ∈ doneAt d xs ok) :
    x ∈ doneAt d xs ok := by
  apply (finished ..).mpr
  refine ⟨List.mem_filter.mpr ⟨m,valid _ (self _ _ _ m)⟩,?_⟩
  intro z h
  rcases (conditions ..).mp h with ⟨a,b⟩|⟨⟨y,a,b⟩,c⟩
  · simp [valid _ a] at b
  · exact supplied _ a _ b c

def allLocal : Nat → Bool := fun _ => true
def pair : Deps | 0 => [1] | 1 => [0,2] | _ => []
-- Removing internal edges alone can release half of a blocked pair.
#guard close (Groups.cut pair [0,1]) [0,1] == [0]
#guard doneAt pair [0,1] allLocal == []
#guard doneAt pair [0,1,2] allLocal == [0,1,2]
#guard doneAt pair [0,1,2] (fun k => k != 1) == [2]
#guard group pair [0,1,2] 0 == [0,1]
#guard rounds (needs pair [0,1,2] allLocal) [0,1,2] 1 == [2]
#guard doneAt Groups.two [0,1] allLocal == [0,1]
#guard doneAt (fun _ => [0]) [0] allLocal == [0]
#guard doneAt (fun _ => [0]) [0] (fun _ => false) == []

-- Group timing does not unify different numeric choices. Use the
-- previous scalar selector, excluding feedback until after commitment.
def pick (d xs ok x g) :=
  if x ∈ doneAt d xs ok then finishLocal g else Decision.pending []
theorem choiceOrder (p : xs.Perm ys) (d ok x g) :
    pick d xs ok x g = pick d ys ok x g := by
  simp only [pick,permuted p]

def scale : Group := {mapNumbers with requests := num 3}
#guard pick pair [0,1] allLocal 0 whole == .pending []
#guard pick pair [0,1,2] allLocal 0 whole == .fixed 0
#guard pick pair [0,1,2] allLocal 1 scale == .fixed 3
#guard validate (finishLocal mapNumbers) [] (num 3) == .fixed 0
#guard finishLocal scale == .fixed 3
def loop : Group := {callbacks := [Timing.cycle],bound := intBound}
#guard before [Timing.cycle] intBound [] none == .pending []
#guard finishLocal loop == .fixed 1
#guard validate (finishLocal loop) (num 1) [] == .fixed 1
#guard validate (finishLocal loop) (num 3) [] == .reject
#guard finishLocal {loop with body := num 3} == .fixed 3
#guard finishLocal {loop with bound := none} == .pending []
end Receivers
end CallStudy
