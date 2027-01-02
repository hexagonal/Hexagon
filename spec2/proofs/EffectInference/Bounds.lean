import EffectInference.Parameters
namespace Dep.Param
variable {b n k : Nat}

-- A receiver can have a calculated domain. Compare two additive rows
-- at the definition's chosen permissions. True -> q is a live demand,
-- p -> False is silence. A disjunction on the right is never split.
structure Bound (b : Nat) where
  lhs : Code b
  rhs : Code b
abbrev Rules (b : Nat) := List (Bound b)
def valid (s : Rules b) (x : Env b) :=
  ∀ e ∈ s, e.lhs.run x → e.rhs.run x
def trim (s : Rules b) (x : Env b) : Env b := fun i =>
  x i && s.all fun e => !e.lhs.takes i || e.rhs.run x

def descend (s : Rules b) : Nat → Env b
  | 0 => fun _ => true
  | a+1 => trim s (descend s a)
def pick (s : Rules b) := descend s b

theorem keeps (s : Rules b) (x : Env b) (v : valid s x) (a : Nat) :
    Slots.le x (descend s a) := by
  induction a with
  | zero => exact fun _ _ => rfl
  | succ a ih =>
    intro i on
    simp only [descend,trim,Bool.and_eq_true,List.all_eq_true,Bool.or_eq_true,Bool.not_eq_true']
    refine ⟨ih i on,?_⟩
    intro e h
    cases t : e.lhs.takes i
    · exact .inl rfl
    exact .inr (monotone _ (codeAdd _) _ _ ih (v e h ((run_iff _ _).mpr (.inr ⟨i,t,on⟩))))

theorem drops (s : Rules b) (a : Nat) (h : descend s a ≠ descend s (a+1)) :
    Ties.count (descend s (a+1)) < Ties.count (descend s a) := by
  have le : Slots.le (descend s (a+1)) (descend s a) :=
    fun _ t => ((Bool.and_eq_true _ _).mp t).1
  apply (Recur.scoreAux _ _ le (List.finRange b)).2
  exact Classical.byContradiction fun no =>
    h (funext fun i => Classical.byContradiction fun d => no ⟨i,List.mem_finRange i,Ne.symm d⟩)

theorem stops (s : Rules b) : pick s = trim s (pick s) := by
  have aux (a : Nat) (h : descend s a ≠ descend s (a+1)) :
      Ties.count (descend s (a+1)) + (a+1) ≤ b := by
    induction a with
    | zero =>
      have p := drops s 0 h
      have t : Ties.count (descend s 0) ≤ b := by
        unfold Ties.count; simpa using List.length_filter_le (descend s 0) (List.finRange b)
      omega
    | succ a ih =>
      have t := ih (fun u => h (congrArg (trim s) u))
      have p := drops s (a+1) h
      omega
  apply Classical.byContradiction
  intro bad
  have := aux b bad
  omega

theorem greatest (s : Rules b) (x : Env b) (v : valid s x) :
    valid s (pick s) ∧ Slots.le x (pick s) := by
  have le := keeps s x v b
  refine ⟨?_,le⟩
  intro e m a
  rcases (run_iff _ _).mp a with base|⟨i,t,on⟩
  · exact monotone _ (codeAdd _) _ _ le (v e m ((run_iff _ _).mpr (.inl base)))
  · rw [stops] at on
    have w := List.all_eq_true.mp ((Bool.and_eq_true _ _).mp on).2 e m
    simpa [t] using w

def accepts (s : Rules b) :=
  s.all fun e => !e.lhs.run (pick s) || e.rhs.run (pick s)
theorem decides (s : Rules b) : accepts s ↔ ∃ x, valid s x := by
  have a : accepts s ↔ valid s (pick s) := by
    simp only [accepts,valid,List.all_eq_true,Bool.or_eq_true,Bool.not_eq_true']
    exact forall_congr' fun _ => forall_congr' fun _ => by grind
  exact a.trans ⟨fun v => ⟨_,v⟩,fun ⟨x,h⟩ => (greatest s x h).1⟩

-- Compare with the declarative test: freeze each permission choice,
-- solve the recursion, then check all obligations. Both sides of a
-- comparison can refer to group members and formal maxima.
structure Test (n b k : Nat) where
  caps : Fin n → Code b
  l : E n b k
  r : E n b k
def compile (g : G n b k) (t : Test n b k) : Bound b :=
  ⟨row g t.l t.caps, row g t.r t.caps⟩
def legal (g : G n b k) (ts : List (Test n b k)) (p : Env b) :=
  ∀ t ∈ ts, let y := fun i => (t.caps i).run p
            let s := Recur.solve (frozen g p)
            Recur.eval s (freeze p t.l) y → Recur.eval s (freeze p t.r) y

theorem compiled (g : G n b k) (ts : List (Test n b k)) (p : Env b) :
    valid (ts.map (compile g)) p ↔ legal g ts p := by
  constructor
  · intro h t m
    have v := h (compile g t) (List.mem_map_of_mem m)
    simpa only [compile,rowSpec] using v
  · intro h e u
    obtain ⟨t,m,rfl⟩ := List.mem_map.mp u
    simpa only [compile,rowSpec] using h t m

theorem decision (g : G n b k) (ts : List (Test n b k)) :
    accepts (ts.map (compile g)) ↔ ∃ p, legal g ts p := by
  simp only [decides,compiled]

theorem maximal (g : G n b k) (ts : List (Test n b k)) (p : Env b) (v : legal g ts p) :
    let fixed := pick (ts.map (compile g))
    legal g ts fixed ∧ Slots.le p fixed := by
  have a := greatest _ _ ((compiled _ _ _).mpr v)
  exact ⟨(compiled _ _ _).mp a.1,a.2⟩
end Dep.Param
