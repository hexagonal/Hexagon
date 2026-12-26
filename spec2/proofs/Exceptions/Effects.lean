import Std
namespace Effects

-- n recursive effect coordinates; inputs are the callback failure bits.
-- In a handler, outside includes all guards and handler bodies.
inductive Formula (n : Nat)
  | bit (b : Bool)
  | input (i : Nat)
  | recCall (i : Fin n)
  | join (x y : Formula n)
  | handle (covered : Bool) (subject outside : Formula n)
  deriving Repr

abbrev Bits (n : Nat) := Fin n → Bool
abbrev Callbacks := Nat → Bool
abbrev Group (n : Nat) := Fin n → Formula n
variable {n : Nat}
def eval (cb : Callbacks) (s : Bits n) : Formula n → Bool
  | .bit b => b
  | .input i => cb i
  | .recCall i => s i
  | .join a b => eval cb s a || eval cb s b
  | .handle c a b => eval cb s b || (eval cb s a && !c)

def disj {I : Type} (x y : I → Bool) := fun i => x i || y i

theorem unionLaw (p : Formula n) (a b : Callbacks) (x y : Bits n) :
    eval (disj a b) (disj x y) p = (eval a x p || eval b y p) := by
  induction p with
  | bit v => simp [eval]
  | input | recCall => rfl
  | join p q hp hq =>
    simp only [eval,hp,hq]
    cases eval a x p <;> cases eval a x q <;> cases eval b y p <;> rfl
  | handle c p q hp hq =>
    simp only [eval,hp,hq]
    cases c <;> cases eval a x p <;> cases eval a x q <;> cases eval b y p <;>
      cases eval b y q <;> rfl

def step (g : Group n) (a : Callbacks) (x : Bits n) : Bits n :=
  fun i => eval a x (g i)
def sub (x y : Bits n) := ∀ i, x i → y i
theorem mono (g : Group n) (a : Callbacks) (x y : Bits n) (h : sub x y) :
    sub (step g a x) (step g a y) := by
  have aa : disj a a = a := by funext i; simp [disj]
  have xy : disj x y = y := by
    funext i
    specialize h i
    cases p : x i <;> cases q : y i <;> simp_all [disj]
  intro i r
  have d := unionLaw (g i) a a x y
  rw [aa,xy] at d
  change eval a x (g i) = true at r
  simpa [r,step] using d

def iter (g : Group n) (a : Callbacks) : Nat → Bits n
  | 0 => fun _ => false
  | k+1 => step g a (iter g a k)

theorem grows (g : Group n) (a : Callbacks) (k : Nat) :
    sub (iter g a k) (iter g a (k+1)) := by
  induction k with
  | zero => intro i h; contradiction
  | succ k ih => exact mono g a _ _ ih

def count (x : Bits n) (l : List (Fin n)) := (l.filter x).length

theorem countLe (x y : Bits n) (h : sub x y) (l : List (Fin n)) :
    count x l ≤ count y l := by
  unfold count
  induction l with
  | nil => exact Nat.le_refl _
  | cons i l ih =>
    specialize h i
    cases p : x i <;> cases q : y i <;> simp_all [List.filter] <;> omega

theorem strict (x y : Bits n) (h : sub x y) (i : Fin n) (d : x i ≠ y i)
    (l : List (Fin n)) (m : i ∈ l) : count x l < count y l := by
  induction l with
  | nil => contradiction
  | cons j l ih =>
    rcases List.mem_cons.mp m with e | e
    · subst j
      have r := countLe x y h l
      specialize h i
      cases p : x i <;> cases q : y i <;> simp_all [count,List.filter] <;> omega
    · specialize ih e
      specialize h j
      cases p : x j <;> cases q : y j <;> simp_all [count,List.filter] <;> omega

theorem growingCount (g : Group n) (a : Callbacks) (k : Nat)
    (d : iter g a k ≠ iter g a (k+1)) :
    count (iter g a k) (List.finRange n) < count (iter g a (k+1)) (List.finRange n) := by
  have diff : ∃ i, iter g a k i ≠ iter g a (k+1) i := by
    apply Classical.byContradiction
    intro h
    exact d (funext (fun i => Classical.byContradiction (fun q => h ⟨i,q⟩)))
  obtain ⟨i,hi⟩ := diff
  exact strict _ _ (grows g a k) i hi (List.finRange n) (by simp)

theorem growthBound (g : Group n) (a : Callbacks) (k : Nat)
    (d : iter g a k ≠ iter g a (k+1)) :
    k+1 ≤ count (iter g a (k+1)) (List.finRange n) := by
  induction k with
  | zero => have := growingCount g a 0 d; omega
  | succ k ih =>
    have prev : iter g a k ≠ iter g a (k+1) := fun e => d (congrArg (step g a) e)
    have h := growingCount g a (k+1) d
    have pre := ih prev
    omega

def solve (g : Group n) (a : Callbacks) := iter g a n
theorem fixed (g : Group n) (a : Callbacks) : step g a (solve g a) = solve g a := by
  symm
  apply Classical.byContradiction
  intro d
  have h := growthBound g a n d
  have e : count (iter g a (n+1)) (List.finRange n) ≤ n := by
    unfold count
    simpa using List.length_filter_le (iter g a (n+1)) (List.finRange n)
  omega

theorem least (g : Group n) (a : Callbacks) (x : Bits n)
    (h : sub (step g a x) x) : sub (solve g a) x := by
  suffices ∀ k, sub (iter g a k) x from this n
  intro k
  induction k with
  | zero => intro i hi; contradiction
  | succ k ih => exact fun i r => h i (mono g a _ _ ih i r)

theorem callbackJoin (g : Group n) (a b : Callbacks) :
    solve g (disj a b) = disj (solve g a) (solve g b) := by
  suffices ∀ k, iter g (disj a b) k = disj (iter g a k) (iter g b k) from this n
  intro k
  induction k with
  | zero => rfl
  | succ k ih =>
    simp only [iter,ih]
    funext i
    exact unionLaw _ _ _ _ _

-- If coverage were defined by the failure being solved, a negative
-- edge would allow x = !x. No such edge occurs in Formula.
theorem circular : ¬ ∃ x : Bool, x = (!x) := by
  rintro ⟨x,h⟩
  cases x <;> contradiction

def demo (covered : Bool) : Group 2
  | 0 => .handle covered (.input 0) (.recCall 1)
  | _ => .join (.input 1) (.recCall 0)
def only (j : Nat) : Callbacks := fun i => i == j
#guard !solve (demo true) (only 0) 0
#guard !solve (demo true) (only 0) 1
#guard solve (demo false) (only 0) 1
#guard solve (demo true) (only 1) 0
end Effects
