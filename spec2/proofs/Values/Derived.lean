/- Derivation only. Data is a constructor applied to components. A leaf is a
   value of a fundamental type (Dec, Float, String, Set, Map ...) given by its
   specified content, for which the language supplies the comparison. -/
namespace Derived
inductive Data (Leaf : Type) where
  | leaf (x : Leaf)
  | con (name : Nat) (parts : List (Data Leaf))

variable {L : Type} [DecidableEq L]
mutual
def same : Data L → Data L → Bool
  | .leaf x, .leaf y => decide (x = y)
  | .con c xs, .con d ys => decide (c = d) && sames xs ys
  | _, _ => false
def sames : List (Data L) → List (Data L) → Bool
  | [], [] => true
  | x::xs, y::ys => same x y && sames xs ys
  | _, _ => false
end

mutual
theorem exact : ∀ x y : Data L, same x y = true ↔ x = y
  | .leaf x, .leaf y => by simp [same]
  | .con c xs, .con d ys => by simp [same, exacts xs ys]
  | .leaf _, .con _ _ => by simp [same]
  | .con _ _, .leaf _ => by simp [same]
theorem exacts : ∀ xs ys : List (Data L), sames xs ys = true ↔ xs = ys
  | [], [] => by simp [sames]
  | x::xs, y::ys => by simp [sames, exact x y, exacts xs ys]
  | [], _::_ => by simp [sames]
  | _::_, [] => by simp [sames]
end

-- So the promise needs no work from the author, and it is not limited to pure
-- or public code. R may be an outcome, or a whole trace from a fixed world.
theorem everything {R : Type} (f : Data L → R) (x y : Data L) (h : same x y = true) :
    f x = f y := congrArg f ((exact x y).mp h)
theorem world {W R : Type} (f : Data L → W → R × W) (w : W) (x y : Data L)
    (h : same x y = true) : f x w = f y w := by rw [(exact x y).mp h]

-- Derivation does not prove the separate law for an arbitrary Eq.
theorem eqDependency {L : Type} [DecidableEq L]
    (eq : Derived.Data L → Derived.Data L → Bool) :
    (∀ x y, Derived.same x y = true → eq x y = true) ↔ ∀ x, eq x x = true := by
  constructor
  · exact fun h x => h x x ((Derived.exact x x).mpr rfl)
  · intro h x y k
    rw [(Derived.exact _ _).mp k]
    exact h y
end Derived
