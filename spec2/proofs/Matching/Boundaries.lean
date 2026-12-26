import Std
namespace Coverage

-- View the Plan declaration as a one-step functor.
inductive Layer (a child : Type) where
 | done (v : a)
 | retry (rest : child) (v : a)

theorem layer_possible (a child : Type) :
    Nonempty (Layer a child) ↔ Nonempty a := by
  constructor
  · rintro ⟨x⟩
    cases x with
    | done v | retry _ v => exact ⟨v⟩
  · rintro ⟨v⟩
    exact ⟨.done v⟩

def doneOnly {a child : Type} : Layer a child → Bool
  | .done _ => true
  | .retry _ _ => false

theorem condition {a c : Type} [Nonempty a] :
    (∀ p : Layer a c, doneOnly p = true) ↔ ¬ Nonempty c := by
  constructor
  · rintro h ⟨x⟩
    obtain ⟨v⟩ := ‹Nonempty a›
    exact Bool.false_ne_true (h (.retry x v))
  · intro h p
    cases p with
    | done _ => rfl
    | retry x _ => exact (h ⟨x⟩).elim

-- An unknown slot at the declaration cut can carry a symbolic witness.
-- Looking one layer further into Plan(Never) loses this witness.
theorem plan :
    (¬ ∀ p : Layer Int Unit, doneOnly p = true) ∧
    (∀ p : Layer Int (Layer Empty Unit), doneOnly p = true) := by
  rw [condition, condition, layer_possible]
  exact ⟨fun h => h ⟨()⟩, fun ⟨e⟩ => nomatch e⟩

-- An abstract shape is a pair after validating each written literal pair.
-- A concrete rational additionally satisfies the invariant below.
def Canonical (n : Int) (d : Nat) := 0 < d ∧ Nat.gcd n.natAbs d = 1

theorem canonical_zero (d : Nat) : Canonical 0 d ↔ d = 1 := by
  simp [Canonical]
  omega

def residual (n : Int) (d : Nat) := ¬ (n = 0 ∧ d = 1) ∧ n = 0

theorem actual_shadow : ¬∃ n d, Canonical n d ∧ residual n d := by
  rintro ⟨_,d,h,first,rfl⟩
  exact first ⟨rfl, (canonical_zero d).mp h⟩

theorem symbolic_live : ∃ n d, 0 < d ∧ residual n d :=
  ⟨0,2, by decide, by unfold residual; decide⟩

-- An ordinary wildcard after zero-numerator and nonzero-specific rows is
-- still needed whenever an admitted row can miss an actual value.
theorem relaxation {Shape : Type} (valid hit : Shape → Prop) :
    (∀ x, hit x) → (∀ x, valid x → hit x) := fun h x _ => h x

end Coverage
