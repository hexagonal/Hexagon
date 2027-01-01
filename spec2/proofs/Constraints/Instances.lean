import Constraints.Basis
namespace ConstraintStudy
namespace Instances
open CallStudy Inheritance Basis
variable {m n : Nat} (p : Public m)

-- One nominal type constructor T of arity n. Each instance for T has
-- independent requirements on its n parameters. No hidden equations.
structure Table (m n : Nat) where
  present : Fin m → Bool
  needs : Fin m → Fin n → Face m

abbrev World (m n : Nat) := Fin n → Fin m → Prop
variable (t : Table m n)

def supports (w : World m n) (c : Fin m) : Prop :=
  t.present c ∧ ∀ i, contains (t.needs c i) (w i)

-- Declaration check by finite reachability. Check all immediate bases.
def valid := ∀ c b, (c,b) ∈ p.bases → t.present c →
  t.present b ∧ ∀ i, ∀ k ∈ t.needs b i, has p (t.needs c i) k

theorem sound (ok : valid p t) (w : World m n) (cl : ∀ i, closed p (w i)) :
    closed p (supports t w) := by
  rintro c b e ⟨pc,rc⟩
  obtain ⟨pb,h⟩ := ok c b e pc
  exact ⟨pb,fun i k hk => (exactHas ..).mp (h i k hk) (w i) (cl i) (rc i)⟩

-- Necessity for all interpretations of the parameters. Choose a world
-- where a parameter has precisely the consequences of its premises.
theorem complete (law : ∀ w, (∀ i, closed p (w i)) → closed p (supports t w)) :
    valid p t := by
  intro c b e pc
  let w : World m n := fun i j => has p (t.needs c i) j
  have cl : ∀ i, closed p (w i) :=
    fun _ _ _ edge hj => above p hj (Paths.step (Paths.start ..) edge)
  have hc : supports t w c := ⟨pc,fun _ j h => List.any_eq_true.mpr ⟨j,h,Paths.start ..⟩⟩
  exact law w cl c b e hc

-- Demands at one parameter after deleting the known outer head.
def residual (s : Face m) (i : Fin n) := s.flatMap (fun c => t.needs c i)
theorem expands (s : Face m) (w : World m n) :
    contains s (supports t w) ↔
    (∀ c ∈ s, t.present c) ∧ ∀ i, contains (residual t s i) (w i) := by
  constructor
  · intro h
    refine ⟨fun c hc => (h c hc).1, ?_⟩
    intro i a ha
    obtain ⟨c,hc,hk⟩ := List.mem_flatMap.mp ha
    exact (h c hc).2 i a hk
  · rintro ⟨a,b⟩ c hc
    exact ⟨a c hc,fun i k hk => b i k (List.mem_flatMap.mpr ⟨c,hc,hk⟩)⟩

theorem availability (ok : valid p t) {s r : Face m} (e : same p s r) :
    (∀ c ∈ s, t.present c) ↔ (∀ c ∈ r, t.present c) := by
  exact e (fun c => t.present c) (fun i j edge a => (ok i j edge a).1)

-- If all requested instances exist, simplifying before or after reducing
-- a known head gives the same canonical interface for each parameter.
theorem commute (ok : valid p t) {s r : Face m} (e : same p s r)
    (present : ∀ c ∈ s, t.present c) (i : Fin n) :
    basis p (residual t s i) = basis p (residual t r i) := by
  apply unique
  intro P cl
  let w : World m n := fun j a => j = i → P a
  have closedW : ∀ j, closed p (w j) := fun _ a b edge v h => cl a b edge (v h)
  have atI (u : Face m) (ready : ∀ c ∈ u, t.present c) :
      contains u (supports t w) ↔ contains (residual t u i) P := by
    rw [expands]
    exact ⟨fun h k a => h.2 i k a rfl,
      fun h => ⟨ready,fun j k a ji => h k (ji ▸ a)⟩⟩
  rw [← atI s present,← atI r ((availability p t ok e).mp present)]
  exact e _ (sound p t ok w closedW)
end Instances
end ConstraintStudy
