/-!
A mathematical numeral is forced by zero, one and repeated addition.
No injectivity, cancellation or commutativity of multiplication is
assumed. These laws use numerical equality. Replacing an evaluation by
binary construction also requires preservation of observable behaviour.
-/
namespace NumeralValues

structure Semiring (A : Type) where
  zero : A
  one : A
  add : A → A → A
  mul : A → A → A
  assoc : ∀ a b c, add (add a b) c = add a (add b c)
  comm : ∀ a b, add a b = add b a
  addZero : ∀ a, add a zero = a
  mulAssoc : ∀ a b c, mul (mul a b) c = mul a (mul b c)
  mulOne : ∀ a, mul a one = a
  oneMul : ∀ a, mul one a = a
  mulZero : ∀ a, mul a zero = zero
  zeroMul : ∀ a, mul zero a = zero
  left : ∀ a b c, mul a (add b c) = add (mul a b) (mul a c)
  right : ∀ a b c, mul (add a b) c = add (mul a c) (mul b c)

namespace Semiring
variable {A : Type} (s : Semiring A)

def numeral : Nat → A
  | 0 => s.zero
  | n+1 => s.add (numeral n) s.one

theorem atOne : s.numeral 1 = s.one := by
  rw [numeral,numeral,s.comm,s.addZero]

theorem plus (m n : Nat) :
    s.numeral (m+n) = s.add (s.numeral m) (s.numeral n) := by
  induction n with
  | zero => exact (s.addZero _).symm
  | succ n ih =>
    rw [Nat.add_succ,numeral,ih,show s.numeral (n+1) = s.add (s.numeral n) s.one from rfl,s.assoc]

theorem times (m n : Nat) :
    s.numeral (m*n) = s.mul (s.numeral m) (s.numeral n) := by
  induction n with
  | zero => exact (s.mulZero _).symm
  | succ n ih =>
    rw [Nat.mul_succ,s.plus,ih,show s.numeral (n+1) = s.add (s.numeral n) s.one from rfl,s.left,s.mulOne]

-- In particular x + x, x * 2 and 2 * x agree at a fixed type.
-- These are equalities of values, never an evaluation-order rewrite.
theorem double (x : A) :
    s.mul x (s.numeral 2) = s.add x x ∧ s.mul (s.numeral 2) x = s.add x x := by
  have two : s.numeral 2 = s.add s.one s.one := by
    change s.add (s.numeral 1) s.one = _
    rw [s.atOne]
  rw [two,s.left,s.right,s.mulOne,s.oneMul]
  exact ⟨rfl,rfl⟩

-- In particular, take f to be the lawful widening from Nat.
theorem agrees (f : Nat → A) (z : f 0 = s.zero) (o : f 1 = s.one)
    (h : ∀ i j, f (i+j) = s.add (f i) (f j)) (n : Nat) :
    s.numeral n = f n := by
  induction n with
  | zero => exact z.symm
  | succ n ih => rw [numeral, ih, h n 1, o]

theorem faithful (f : Nat → A) (z : f 0 = s.zero) (o : f 1 = s.one)
    (h : ∀ i j, f (i+j) = s.add (f i) (f j))
    (inj : ∀ i j, f i = f j → i = j) (i j : Nat) :
    s.numeral i = s.numeral j ↔ i = j := by
  rw [s.agrees f z o h i, s.agrees f z o h j]
  exact ⟨inj i j, fun e => congrArg f e⟩

-- One recursive call per bit. No repeated linear loop is necessary.
def binary (n : Nat) : A :=
  if n = 0 then s.zero
  else
    let half := binary (n / 2)
    let twice := s.add half half
    if n % 2 = 0 then twice else s.add twice s.one
termination_by n
decreasing_by omega

theorem binary_correct (n : Nat) : s.binary n = s.numeral n := by
  rw [binary]
  split
  next h => subst n; rfl
  next h =>
    rw [binary_correct (n / 2)]
    dsimp only
    rw [← s.plus]
    split
    next he => exact congrArg s.numeral (by omega)
    next ho =>
      change s.numeral (n/2+n/2+1) = s.numeral n
      exact congrArg s.numeral (by omega)
termination_by n
decreasing_by omega
end Semiring
end NumeralValues
