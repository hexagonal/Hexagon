import EffectInference.Permissions
namespace Dep.Ties
variable {n : Nat}

-- A fixed shape, one axis. A formal permission is a bit. The target of
-- a flow is either another bit or a fixed ceiling (none = silence).
structure Edge (n : Nat) where
  src : Code n
  dst : Option (Fin n)
def limit (x : Env n) (d : Option (Fin n)) := d.elim false x
def respectsEdge (e : Edge n) (x : Env n) := e.src.run x → limit x e.dst
structure Scheme (n : Nat) where
  edges : List (Edge n)
  live : List (Code n)
def valid (s : Scheme n) (x : Env n) :=
  (∀ e ∈ s.edges, respectsEdge e x) ∧ (∀ q ∈ s.live, q.run x)

-- Backwards propagation of silence. A demanded positive mark cannot
-- take part in this step. Constants are checked even with no inputs.
def trim (s : Scheme n) (x : Env n) : Env n := fun i =>
  x i && s.edges.all fun e => !e.src.takes i || limit x e.dst

def iter (s : Scheme n) : Nat → Env n
  | 0 => fun _ => true
  | k+1 => trim s (iter s k)

theorem down (s : Scheme n) (k : Nat) : Slots.le (iter s (k+1)) (iter s k) :=
  fun _ h => ((Bool.and_eq_true _ _).mp h).1

theorem retained (s : Scheme n) {x : Env n} (v : valid s x) (k : Nat) :
    Slots.le x (iter s k) := by
  induction k with
  | zero => exact fun _ _ => rfl
  | succ k ih =>
    intro i a
    simp only [iter, trim, Bool.and_eq_true,List.all_eq_true,Bool.or_eq_true,Bool.not_eq_true']
    refine ⟨ih i a,?_⟩
    intro e m
    cases b : e.src.takes i
    · exact .inl rfl
    have t := v.1 e m ((run_iff _ _).mpr (.inr ⟨i,b,a⟩))
    right
    cases d : e.dst with
    | none => simp [d,limit] at t
    | some j => exact ih j (by simpa [limit,d] using t)

def count (x : Env n) := ((List.finRange n).filter x).length
theorem progress (s : Scheme n) (k : Nat) (h : iter s k ≠ iter s (k+1)) :
    count (iter s (k+1)) < count (iter s k) := by
  apply (Recur.scoreAux _ _ (down s k) (List.finRange n)).2
  exact Classical.byContradiction fun no =>
    h (funext fun i => Classical.byContradiction fun d =>
      no ⟨i,List.mem_finRange i, Ne.symm d⟩)

theorem drop (s : Scheme n) (k : Nat) (h : iter s k ≠ iter s (k+1)) :
    count (iter s (k+1)) + (k+1) ≤ n := by
  induction k with
  | zero =>
    have p := progress s 0 h
    have u : count (iter s 0) ≤ n := by
      unfold count; simpa using List.length_filter_le (iter s 0) (List.finRange n)
    omega
  | succ k ih =>
    have ne : iter s k ≠ iter s (k+1) := fun eq => h (congrArg (trim s) eq)
    have := ih ne
    have := progress s (k+1) h
    omega

def top (s : Scheme n) := iter s n
theorem stable (s : Scheme n) : top s = trim s (top s) := by
  apply Classical.byContradiction
  intro bad
  have := drop s n bad
  omega

theorem greatest (s : Scheme n) {x : Env n} (v : valid s x) : valid s (top s) := by
  have le : Slots.le x (top s) := retained s v n
  refine ⟨?_,fun q m => monotone _ (codeAdd q) _ _ le (v.2 q m)⟩
  intro e m a
  rcases (run_iff _ _).mp a with b|⟨i,t,on⟩
  · have h := v.1 e m ((run_iff _ _).mpr (.inl b))
    cases d : e.dst with
    | none => simp [d,limit] at h
    | some j => exact le j (by simpa [d,limit] using h)
  · rw [stable s] at on
    have ok := List.all_eq_true.mp ((Bool.and_eq_true _ _).mp on).2 e m
    simpa [t] using ok

def check (s : Scheme n) (x : Env n) :=
  (s.edges.all fun e => !e.src.run x || limit x e.dst) && (s.live.all fun q => q.run x)

theorem exactCheck (s : Scheme n) : check s (top s) ↔ ∃ x, valid s x := by
  have h : check s (top s) ↔ valid s (top s) := by
    simp only [check,valid,respectsEdge,Bool.and_eq_true,List.all_eq_true,
      Bool.or_eq_true,Bool.not_eq_true']
    exact and_congr (forall_congr' fun _ => forall_congr' fun _ => by grind) Iff.rfl
  exact h.trans ⟨fun v => ⟨_,v⟩,fun ⟨_,v⟩ => greatest _ v⟩

def plus (s r : Scheme n) : Scheme n := ⟨s.edges ++ r.edges,s.live ++ r.live⟩
theorem merged (s r : Scheme n) (x : Env n) :
    valid (plus s r) x ↔ valid s x ∧ valid r x := by
  simp only [valid,plus,List.mem_append]
  grind

-- The caller adds constraints to the published relation, never to the body.
theorem caller (s r : Scheme n) :
    check (plus s r) (top (plus s r)) ↔ ∃ x, valid s x ∧ valid r x := by
  simp only [exactCheck,merged]

theorem sameAnswer (s r : Scheme n) (h : ∀ x, valid s x ↔ valid r x) {x : Env n}
    (v : valid s x) : top s = top r := by
  have l := retained r ((h _).mp (greatest s v)) n
  have u := retained s ((h _).mpr (greatest r ((h _).mp v))) n
  funext i
  exact Bool.eq_iff_iff.mpr ⟨l i,u i⟩
end Dep.Ties
