import Std
namespace ConstraintStudy
namespace LocalEvidence

-- A finite environment with two independent providers. The reference
-- and the code for each provider are separate. The reference is private.
structure Limit where cap : Nat
structure Exactly where amount : Nat

inductive Ref : Type → Type where
  | limit : Ref Limit
  | exactAmount : Ref Exactly

def accepts : {P : Type} → Ref P → P → Nat → Bool
  | _, .limit, p, n => decide (n ≤ p.cap)
  | _, .exactAmount, p, n => decide (n = p.amount)

-- A dictionary's 'both' needs another instance of the same constraint
-- at invocation. Its construction doesn't need such an instance.
structure Dictionary (P : Type) where
  ok : P → Nat → Bool
  both : {R : Type} → Ref R → P → R → Nat → Bool

def build (owner : Ref P) : Dictionary P where
  ok := accepts owner
  both other p r n := accepts owner p n && accepts other r n

theorem sibling (owner : Ref P) (other : Ref R) (p : P) (r : R) (n : Nat) :
    (build owner).both other p r n =
    ((build owner).ok p n && (build other).ok r n) := rfl

theorem sameInstance (owner : Ref P) (p : P) (n : Nat) :
    (build owner).both owner p p n = (build owner).ok p n := by
  rw [sibling]; simp

def twoUses (d : Dictionary P) (p : P) :=
  (d.both .limit p ⟨3⟩ 2, d.both .exactAmount p ⟨3⟩ 2)
#guard twoUses (build .limit) ⟨2⟩ == (true,false)
#guard twoUses (build .exactAmount) ⟨2⟩ == (true,false)
end LocalEvidence
end ConstraintStudy
