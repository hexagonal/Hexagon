import Calls.Friendly
namespace CallStudy
namespace Optimum
open Closure Friendly
variable {n : Nat}
abbrev Port (n : Nat) := Fin n → Option Bool
structure Problem (n : Nat) where
  rs : List (Rule (Fin n))
  l : Env (Fin n)
  u : Env (Fin n)
  ports : Port n
variable (p : Problem n)
def ok := solution p.rs p.l p.u
def test (x : Env (Fin n)) := decide (∀ i, x i ≤ p.u i)
theorem tested (x : Env (Fin n)) : test p x = true ↔ fits p.u x := decide_eq_true_iff
def trial (i : Fin n) (k : Nat) := close p.rs (add p.l (i,k))
def exactAt (i : Fin n) (k : Nat) :=
  test p (trial p i k) && (trial p i k i == k)
theorem witness (i : Fin n) (k : Nat) :
    exactAt p i k = true ↔ ∃ x, ok p x ∧ x i = k := by
  simp only [exactAt,Bool.and_eq_true,tested,beq_iff_eq]
  have a := minimum p.rs (add p.l (i,k))
  have b := (push ..).mp a.1.1
  constructor
  · rintro ⟨u,h⟩
    exact ⟨_,⟨⟨b.1,a.1.2⟩,u⟩,h⟩
  · rintro ⟨x,⟨⟨l,f⟩,u⟩,e⟩
    have le := a.2 x ⟨(push ..).mpr ⟨l,by simp [holds,e]⟩,f⟩
    exact ⟨fun j => Nat.le_trans (le j) (u j),
      Nat.le_antisymm (e ▸ le i) (of_decide_eq_true b.2)⟩

def high (i : Fin n) :=
  if exactAt p i 3 then 3 else if exactAt p i 2 then 2 else if exactAt p i 1 then 1 else 0
def bounded := ∀ i, p.u i ≤ 3
theorem through (h : bounded p) {x : Env (Fin n)} (m : ok p x) (i : Fin n) :
    x i ≤ high p i := by
  have e := Nat.le_trans (m.2 i) (h i)
  have w := (witness p i (x i)).mpr ⟨x,m,rfl⟩
  have d : x i = 0 ∨ x i = 1 ∨ x i = 2 ∨ x i = 3 := by omega
  rcases d with r|r|r|r <;> rw [r] at w ⊢ <;> unfold high <;> grind
theorem high_le (i : Fin n) (b : Nat) (w : ∀ x, ok p x → x i ≤ b) :
    high p i ≤ b := by
  have f : ∀ k, exactAt p i k = true → k ≤ b := by
    intro k h
    obtain ⟨x,m,rfl⟩ := (witness ..).mp h
    exact w x m
  unfold high
  split
  · exact f _ ‹_›
  split
  · exact f _ ‹_›
  split
  · exact f _ ‹_›
  · exact Nat.zero_le _

def seed (i : Fin n) :=
  if (p.ports i).isSome then max (p.l i) (high p i) else p.l i
def best := close p.rs (seed p)
def dominates (x y : Env (Fin n)) :=
  ∀ i s, p.ports i = some s → view s (x i) (y i)
def optimal (y : Env (Fin n)) := ok p y ∧ ∀ x, ok p x → dominates p x y
def accept := test p (best p) &&
  decide (∀ i, p.ports i = some true → best p i = 3 → exactAt p i 2 = false)
theorem above (h : bounded p) {x : Env (Fin n)} (m : ok p x) (i : Fin n)
    {s : Bool} (port : p.ports i = some s) : x i ≤ best p i := by
  apply Nat.le_trans _ ((minimum p.rs (seed p)).1.1 i)
  simpa [seed,port] using (show x i ≤ max (p.l i) (high p i) from
    Nat.le_trans (through p h m i) (Nat.le_max_right ..))
theorem sound (h : bounded p) (a : accept p) : optimal p (best p) := by
  simp only [accept,Bool.and_eq_true,tested,decide_eq_true_eq] at a
  have u := (minimum p.rs (seed p)).1
  refine ⟨⟨⟨fun i => Nat.le_trans ?_ (u.1 i),u.2⟩,a.1⟩,?_⟩
  · unfold seed; split <;> omega
  · intro x m i s port
    refine ⟨above p h m i port,?_⟩
    rintro rfl e f
    have g := (witness p i 2).mpr ⟨x,m,e⟩
    simp [a.2 i port f] at g

theorem leastCompletion {x : Env (Fin n)} (m : optimal p x) : below (best p) x := by
  apply (minimum p.rs (seed p)).2
  refine ⟨?_,m.1.1.2⟩
  intro i
  have l := m.1.1.1 i
  cases e : p.ports i with
  | none => simpa [seed,e] using l
  | some s =>
    have k := high_le p i (x i) (fun y hy => (m.2 y hy i s e).1)
    simpa [seed,e] using (Nat.max_le.mpr ⟨l,k⟩)
theorem complete (h : bounded p) : accept p = true ↔ ∃ y, optimal p y := by
  refine ⟨fun a => ⟨_,sound p h a⟩,?_⟩
  rintro ⟨y,m⟩
  have b := leastCompletion p m
  simp only [accept,Bool.and_eq_true,tested,decide_eq_true_eq]
  refine ⟨fun i => Nat.le_trans (b i) (m.1.2 i),?_⟩
  intro i port e
  have eq := Nat.le_antisymm (above p h m.1 i port) (b i)
  cases t : exactAt p i 2 with
  | false => rfl
  | true =>
    obtain ⟨x,w,f⟩ := (witness ..).mp t
    exact False.elim ((m.2 x w i true port).2 rfl f (eq.trans e))
theorem canonical (h : bounded p) (a : accept p) :
    least (optimal p) (best p) :=
  ⟨sound p h a,fun _ m => leastCompletion p m⟩
end Optimum
end CallStudy
