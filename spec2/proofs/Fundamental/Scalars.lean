import Lean

namespace TextModel

theorem elements (s t : String) :
    (s ++ t).toList = s.toList ++ t.toList ∧
    (s ++ t).length = s.length + t.length := by simp

theorem inverse (s : String) (cs : List Char) :
    String.ofList s.toList = s ∧ (String.ofList cs).toList = cs := by simp

-- Units here are numeric UTF-16 code units, independent of byte order.
def units (c : Char) : List Nat :=
  let n := c.toNat
  if n < 65536 then [n] else [55296 + (n-65536)/1024, 56320 + (n-65536)%1024]

def enc (cs : List Char) := cs.flatMap units

def read16 : List Nat → Option (List Char)
  | [] => some []
  | x::xs =>
    if x < 55296 ∨ (57343 < x ∧ x < 65536) then
      (read16 xs).map (List.cons (Char.ofNat x))
    else if 55296 ≤ x ∧ x < 56320 then
      match xs with
      | [] => none
      | y::ys =>
        if 56320 ≤ y ∧ y < 57344 then
          (read16 ys).map (List.cons (Char.ofNat (65536+(x-55296)*1024+(y-56320))))
        else none
    else none

theorem step16 (c : Char) (l : List Nat) :
    read16 (units c ++ l) = (read16 l).map (List.cons c) := by
  have h : c.toNat < 55296 ∨ 57343 < c.toNat ∧ c.toNat < 1114112 := c.valid
  unfold units
  dsimp only
  split
  · change read16 (c.toNat :: l) = _
    have ok : c.toNat < 55296 ∨ (57343 < c.toNat ∧ c.toNat < 65536) := by omega
    rw [read16.eq_def (c.toNat :: l)]
    simp only [ite_eq_left ok, Char.ofNat_toNat]
  · let a := 55296 + (c.toNat-65536)/1024
    let b := 56320 + (c.toNat-65536)%1024
    have ha : 55296 ≤ a ∧ a < 56320 := by unfold a; omega
    have hb : 56320 ≤ b ∧ b < 57344 := by unfold b; omega
    have hn : ¬ (a < 55296 ∨ (57343 < a ∧ a < 65536)) := by omega
    have he : 65536+(a-55296)*1024+(b-56320) = c.toNat := by unfold a b; omega
    change read16 (a::b::l) = _
    rw [read16, ite_eq_right hn, ite_eq_left ha]
    simp only [ite_eq_left hb, he, Char.ofNat_toNat]

theorem decode16 (cs : List Char) : read16 (enc cs) = some cs := by
  induction cs with
  | nil => rfl
  | cons c cs ih =>
    change read16 (units c ++ enc cs) = _
    rw [step16, ih]
    rfl

theorem enc_append (a b : List Char) : enc (a ++ b) = enc a ++ enc b := by
  simp [enc]

theorem both (a b : List Char) :
    (a.utf8Encode ++ b.utf8Encode).utf8Decode? = some (a++b).toArray ∧
    read16 (enc a ++ enc b) = some (a++b) := by
  rw [← List.utf8Encode_append, ← enc_append]
  exact ⟨List.utf8Decode?_utf8Encode, decode16 _⟩

def bom := Char.ofNat 65279

theorem incompatible (f : ByteArray → Option (List Char))
    (preserve : ∀ xs : List Char, f xs.utf8Encode = some xs)
    (strip : ∀ xs : List Char, f (bom::xs).utf8Encode = some xs) : False := by
  have h : (bom::[]) = [] := Option.some.inj ((preserve _).symm.trans (strip []))
  contradiction

#guard read16 [0xD83D] == none
#guard read16 [0xDE00] == none
#guard read16 [0xD83D,0xDE00] == some ['😀']
end TextModel
