import Lean
namespace DecimalSyntax
abbrev D := Fin 10
-- Normalised decimal lexemes. The lexer has checked separators and the
-- spelling of any exponent. A leading unary minus is outside this grammar.
inductive Mark where
  | digit (d : D)
  | point
  | exponent (e : Int)
  | f
  deriving DecidableEq, Repr

def value (xs : List D) := xs.foldl (fun n d => 10*n + d.val) 0
def marks (xs : List D) := xs.map Mark.digit

-- Float retains the source payload for a separate binary64 conversion.
inductive Token where
  | whole (n : Nat)
  | decimal (n places : Nat)
  | floating (n places : Nat) (e : Int)
  deriving DecidableEq, Repr

def shift (n p : Nat) (e : Int) : Token :=
  .decimal (n * 10 ^ (e - p).toNat) ((p : Int) - e).toNat

def split : List Mark → List D × List Mark
  | .digit x :: xs => let r := split xs; (x::r.1,r.2)
  | xs => ([],xs)
def finish (n p : Nat) : List Mark → Option Token
  | [] => some (if p = 0 then .whole n else .decimal n p)
  | [.exponent e] => some (shift n p e)
  | [.f] => some (.floating n p 0)
  | [.exponent e,.f] => some (.floating n p e)
  | _ => none
def parse (xs : List Mark) : Option Token :=
  let (a,r) := split xs
  if a = [] then none else
  match r with
  | .point::rest =>
    let (b,z) := split rest
    if b = [] then none else finish (value (a++b)) b.length z
  | z => finish (value a) 0 z

theorem scan (xs : List D) (r : List Mark) (h : split r = ([],r)) :
    split (marks xs ++ r) = (xs,r) := by
  induction xs with
  | nil => exact h
  | cons x xs ih =>
    change split (.digit x :: (marks xs ++ r)) = _
    simp [split,ih]

def endMarks (e : Option Int) (fp : Bool) :=
  (match e with | some k => [Mark.exponent k] | none => []) ++ if fp then [.f] else []

def print (a b : List D) (e : Option Int) (fp : Bool) :=
  marks a ++ (if b = [] then id else fun rest => Mark.point :: (marks b ++ rest)) (endMarks e fp)

def spec (n p : Nat) (e : Option Int) (fp : Bool) : Token :=
  if fp then .floating n p (e.getD 0) else
  match e with
  | some k => shift n p k
  | none => if p = 0 then .whole n else .decimal n p

theorem roundtrip (a b : List D) (nonempty : a ≠ []) (e : Option Int) (fp : Bool) :
    parse (print a b e fp) = some (spec (value (a++b)) b.length e fp) := by
  have h : split (endMarks e fp) = ([],endMarks e fp) := by cases e <;> cases fp <;> rfl
  by_cases z : b = []
  · subst b
    simp only [parse,print,↓reduceIte,id_eq,scan a _ h,List.append_nil,List.length_nil,nonempty]
    cases e <;> cases fp <;> rfl
  · have k : split (Mark.point :: (marks b ++ endMarks e fp)) =
        ([],Mark.point :: (marks b ++ endMarks e fp)) := rfl
    simp only [parse,print,z,↓reduceIte,scan a _ k,nonempty,scan b _ h]
    cases e <;> cases fp <;> rfl

theorem onlyF (a b : List D) (ne : a ≠ []) (e : Option Int) (fp : Bool) :
    (∃ n p k, parse (print a b e fp) = some (.floating n p k)) ↔ fp = true := by
  rw [roundtrip a b ne]
  cases fp <;> cases e <;> simp [spec,shift] <;> split <;> simp

-- Every natural has a finite decimal expansion with a leading digit.
theorem digits (n : Nat) : ∃ ds : List D, ds ≠ [] ∧ value ds = n := by
  induction n using Nat.strongRecOn with
  | ind n ih =>
    let d : D := ⟨n % 10, Nat.mod_lt _ (by decide)⟩
    by_cases h : n < 10
    · exact ⟨[d],by simp,by simp [value,d,Nat.mod_eq_of_lt h]⟩
    obtain ⟨ds,_,p⟩ := ih (n/10) (by omega)
    refine ⟨ds++[d],by simp,?_⟩
    change value (ds ++ [d]) = n
    unfold value at p ⊢
    rw [List.foldl_append,p]
    exact (Nat.add_comm _ _).trans (Nat.mod_add_div n 10)

theorem pad (n : Nat) (ds : List D) : value (List.replicate n 0 ++ ds) = value ds := by
  induction n with
  | zero => rfl
  | succ n ih => rw [List.replicate_succ]; exact ih

theorem whole (n : Nat) : ∃ a, a ≠ [] ∧ parse (print a [] none false) = some (.whole n) := by
  obtain ⟨a,h,k⟩ := digits n
  exact ⟨a,h,by rw [roundtrip a [] h,List.append_nil,k]; rfl⟩

-- All coefficients and all strictly positive place counts, including
-- leading fractional zeroes and trailing zeroes. No exponent needed.
theorem positivePlaces (n p : Nat) (hp : 0 < p) :
    ∃ a b, a ≠ [] ∧ b.length = p ∧ parse (print a b none false) = some (.decimal n p) := by
  obtain ⟨ds,_,k⟩ := digits n
  let xs := List.replicate (p+1) (0 : D) ++ ds
  let i := xs.length - p
  have more : p < xs.length := by simp [xs]; omega
  have ne : xs.take i ≠ [] := by
    intro h
    have := congrArg List.length h
    simp [i] at this
    omega
  have len : (xs.drop i).length = p := by rw [List.length_drop]; unfold i; omega
  have val : value xs = n := (pad _ _).trans k
  refine ⟨xs.take i,xs.drop i,ne,len,?_⟩
  rw [roundtrip _ _ ne,List.take_append_drop,len,val]
  simp [spec,Nat.ne_of_gt hp]

theorem zeroExp (n p : Nat) : shift n p 0 = .decimal n p := by
  simp [shift]

theorem allPlaces (n p : Nat) :
    ∃ a b e, a ≠ [] ∧ parse (print a b e false) = some (.decimal n p) := by
  cases p with
  | zero =>
    obtain ⟨a,h,k⟩ := digits n
    refine ⟨a,[],some 0,h,?_⟩
    rw [roundtrip _ _ h,List.append_nil,k]
    exact congrArg some (zeroExp _ _)
  | succ p =>
    obtain ⟨a,b,h,_,k⟩ := positivePlaces n (p+1) (by omega)
    exact ⟨a,b,none,h,k⟩

-- Cross multiplication avoids rounding or a dependency on machine floats.
theorem shiftExact (n p : Nat) (e : Int) :
    ∃ m q, shift n p e = .decimal m q ∧
      m * 10^(p + (-e).toNat) = n * 10^(q + e.toNat) := by
  refine ⟨_,_,rfl,?_⟩
  rw [Nat.mul_assoc,← Nat.pow_add]
  have eq : (e - (p : Int)).toNat + (p + (-e).toNat) =
      ((p : Int) - e).toNat + e.toNat := by omega
  rw [eq]
end DecimalSyntax
