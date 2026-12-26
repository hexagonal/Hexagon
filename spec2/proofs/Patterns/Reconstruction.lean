import Std
namespace Views

-- X consists of abstract values, so equality means the same abstract value.
-- None records lack of a normal result. No two abnormal outcomes are identified
-- by a claim about observable behaviour here. Only successful results are used.
structure Face (X P : Type) where
  read : X → Option P
  build : P → Option X
  restore : ∀ {x p}, read x = some p → build p = some x

variable {X P Q : Type}

theorem unique_original (a : Face X P) {x y : X} {p : P}
    (hx : a.read x = some p) (hy : a.read y = some p) : x = y :=
  Option.some.inj ((a.restore hx).symm.trans (a.restore hy))

def translate (a : Face X P) (b : Face X Q) (p : P) := (a.build p).bind b.read

theorem compatible (a : Face X P) (b : Face X Q) {x : X} {p : P}
    (h : a.read x = some p) : translate a b p = b.read x := by
  simp [translate, a.restore h]

theorem both_directions (a : Face X P) (b : Face X Q) {x : X} {p : P} {q : Q}
    (ha : a.read x = some p) (hb : b.read x = some q) :
    translate a b p = some q ∧ translate b a q = some p :=
  ⟨(compatible a b ha).trans hb, (compatible b a hb).trans ha⟩

theorem canonical (a : Face X P) {p q : P} (h : translate a a p = some q) :
    translate a a q = some q := by
  unfold translate at h
  cases e : a.build p with
  | none => simp [e] at h
  | some x =>
    rw [e] at h
    change a.read x = some q at h
    exact (compatible a a h).trans h

-- A signed amount pair, with all figures measured in cents.
abbrev Bill := Int × Int

def amounts : Face Bill (Int × Int) where
  read := some
  build := some
  restore h := h.symm

def statement : Face Bill (Int × Int) where
  read i := some (i.1, i.1 - i.2)
  build p := some (p.1, p.1 - p.2)
  restore := by
    intro i p h
    cases Option.some.inj h
    simp
    exact Prod.ext rfl (by dsimp; omega)

theorem statement_of_amounts (b p : Int) :
    translate amounts statement (b, p) = some (b, b-p) := rfl

def paidOff (i : Bill) : Bool := i.1 == i.2

theorem no_boolean_rebuild :
    ¬ ∃ a : Face Bill Bool, ∀ i, a.read i = some (paidOff i) := by
  rintro ⟨a, h⟩
  have eq : ((1,1) : Bill) = (2,2) :=
    unique_original a (h (1,1)) (h (2,2))
  contradiction

-- Comparing only balances allows an invoice with a different billed amount.
def balance (i : Bill) := i.1 - i.2

theorem coarse_round_trip :
    (∀ i : Bill, balance (balance i, 0) = balance i) ∧
    (∃ i : Bill, (balance i, 0) ≠ i) :=
  ⟨fun i => by simp [balance], (100,70), by decide⟩

-- A non-empty batch stored as a head and a tail. Only the public parts cross
-- between the two views. The back view rotates via a reversed non-empty list.
def turn {A : Type} (x : A × List A) : A × List A :=
  match x.2.reverse with
  | [] => (x.1, [])
  | y :: ys => (y, ys ++ [x.1])

theorem turn_list {A : Type} (x : A × List A) :
    (turn x).1 :: (turn x).2 = (x.1 :: x.2).reverse := by
  simp only [turn, List.reverse_cons]
  cases x.2.reverse <;> simp

theorem turn_turn {A : Type} (x : A × List A) : turn (turn x) = x := by
  have h := turn_list (turn x)
  rw [turn_list x, List.reverse_reverse, List.cons.injEq] at h
  exact Prod.ext h.1 h.2

def swapEnd {A : Type} (x : A × List A) := (x.2.reverse, x.1)

def back (A : Type) : Face (A × List A) (List A × A) where
  read x := some (swapEnd (turn x))
  build p := some (turn (p.2, p.1.reverse))
  restore := by
    intro x p h
    cases Option.some.inj h
    simp [swapEnd]
    exact turn_turn x

theorem back_order {A : Type} (x : A × List A) :
    (swapEnd (turn x)).1 ++ [(swapEnd (turn x)).2] = x.1 :: x.2 := by
  have h := congrArg List.reverse (turn_list x)
  rw [List.reverse_cons, List.reverse_reverse] at h
  exact h

end Views
