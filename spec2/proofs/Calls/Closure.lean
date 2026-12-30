import Std
namespace CallStudy
namespace Closure
variable {V : Type}
abbrev Env (V : Type) := V → Nat
abbrev Fact (V : Type) := V × Nat
abbrev Rule (V : Type) := List (Fact V) × Fact V
def below (x y : Env V) := ∀ v, x v ≤ y v
def holds (x : Env V) (f : Fact V) : Bool := decide (f.2 ≤ x f.1)
def ready (x : Env V) (r : Rule V) := r.1.all (holds x)
def models (rs : List (Rule V)) (l x : Env V) :=
  below l x ∧ ∀ r ∈ rs, ready x r = true → holds x r.2 = true
theorem mono {x y : Env V} (h : below x y) (r : Rule V) (e : ready x r) : ready y r := by
  rw [ready,List.all_eq_true] at *
  intro f m
  exact decide_eq_true (Nat.le_trans (of_decide_eq_true (e f m)) (h f.1))
variable [DecidableEq V]
def add (x : Env V) (f : Fact V) : Env V := fun i => if i = f.1 then max (x i) f.2 else x i
theorem push (l x : Env V) (f : Fact V) :
    below (add l f) x ↔ below l x ∧ holds x f = true := by
  simp only [below,add,holds,decide_eq_true_eq]
  constructor
  · intro h; have s := h f.1; simp [Nat.max_le] at s
    exact ⟨fun i => by by_cases hi : i = f.1; subst i; exact s.1; simpa [hi] using h i,s.2⟩
  · rintro ⟨h,e⟩ i; split
    · subst i; exact Nat.max_le.mpr ⟨h _,e⟩
    · exact h i

-- Every firing permanently removes a clause. Cycles need no special case.
def run : Nat → List (Rule V) → Env V → Env V
  | 0, _, l => l
  | fuel+1, rs, l =>
    match rs.find? (ready l) with
    | none => l
    | some r => run fuel (rs.erase r) (add l r.2)
def close (rs : List (Rule V)) (l : Env V) := run rs.length rs l
theorem remove {rs : List (Rule V)} {l : Env V} {r : Rule V}
    (m : r ∈ rs) (e : ready l r) (x : Env V) :
    models rs l x ↔ models (rs.erase r) (add l r.2) x := by
  constructor
  · rintro ⟨h,k⟩
    exact ⟨(push ..).mpr ⟨h,k r m (mono h r e)⟩,fun a ha => k a (List.mem_of_mem_erase ha)⟩
  · rintro ⟨h,k⟩
    obtain ⟨b,u⟩ := (push ..).mp h
    refine ⟨b,fun a ha => ?_⟩
    by_cases q : a = r
    · subst a; exact fun _ => u
    · exact k a ((List.mem_erase_of_ne q).mpr ha)
def least (P : Env V → Prop) (x : Env V) := P x ∧ ∀ y, P y → below x y
theorem correct (fuel : Nat) (rs : List (Rule V)) (l : Env V) (n : rs.length ≤ fuel) :
    least (models rs l) (run fuel rs l) := by
  induction fuel generalizing rs l with
  | zero =>
    have : rs = [] := List.length_eq_zero_iff.mp (by omega)
    subst rs
    exact ⟨⟨fun _ => Nat.le_refl _,by simp⟩,fun _ h => h.1⟩
  | succ k ih =>
    rw [run]
    cases eq : rs.find? (ready l) with
    | none =>
      exact ⟨⟨fun _ => Nat.le_refl _,fun r m e => False.elim ((List.find?_eq_none.mp eq) r m e)⟩,fun _ h => h.1⟩
    | some r =>
      have m := List.mem_of_find?_eq_some eq
      have e := List.find?_some eq
      have same := funext fun x => propext (remove m e x)
      rw [same]
      exact ih _ _ (by rw [List.length_erase_of_mem m]; omega)

def fits (u x : Env V) := below x u
def solution (rs : List (Rule V)) (l u x : Env V) := models rs l x ∧ fits u x
theorem minimum (rs : List (Rule V)) (l : Env V) :
    least (models rs l) (close rs l) := correct _ _ _ (Nat.le_refl _)
theorem feasible (rs : List (Rule V)) (l u : Env V) :
    fits u (close rs l) ↔ ∃ x, solution rs l u x := by
  constructor
  · exact fun h => ⟨_,(minimum rs l).1,h⟩
  · rintro ⟨x,h,f⟩ i; exact Nat.le_trans ((minimum rs l).2 x h i) (f i)
omit [DecidableEq V] in
theorem unique {p : Env V → Prop} {x y : Env V} (a : least p x) (b : least p y) : x = y :=
  funext fun i => Nat.le_antisymm (a.2 _ b.1 i) (b.2 _ a.1 i)
theorem invariant {rs ss : List (Rule V)} (h : ∀ r, r ∈ rs ↔ r ∈ ss) (l : Env V) :
    close rs l = close ss l := by
  have same : models rs l = models ss l := by funext x; simp only [models,h]
  have p := minimum rs l; rw [same] at p
  exact unique p (minimum ss l)
end Closure
end CallStudy
